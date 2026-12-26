using System.Buffers.Binary;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;

namespace MatPixel.Services.Pictures;

/// <summary>A file that came in and is checked: it lies in the folder of the incoming files until it gets its place.</summary>
public sealed record IncomingFile(string Path, long Size, int Width, int Height, bool HasSmall);

/// <summary>What was wrong with what came in.</summary>
public enum IncomingProblem
{
    None,
    Unreadable,
    TooLarge,
}

/// <summary>
/// The files of the pictures in the volume: <c>/data/pictures/&lt;two letters&gt;/&lt;name&gt;</c>, with the small picture (<c>.small</c>) and the larger one (<c>.view</c>) beside
/// each. The names are made here and never come from a person. A file is written beside its place first and moved there when it is whole. The server does not calculate:
/// it only looks whether a file is what it says it is.
/// </summary>
public sealed class PictureFiles
{
    /// <summary>The largest file that can be kept.</summary>
    public const long MaxFile = 1024L * 1024 * 1024;

    public const int MaxSmall = 2 * 1024 * 1024;

    public const int MaxView = 24 * 1024 * 1024;

    /// <summary>More entries than any picture has: an archive with millions of them would only fill the memory.</summary>
    private const int MaxEntries = 20_000;

    private const string Mixed = "mergedimage.png";

    private static ReadOnlySpan<byte> PngMark => [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

    private readonly string _root;

    public PictureFiles(string dataDirectory)
    {
        _root = Path.Combine(dataDirectory, "pictures");
        Directory.CreateDirectory(Incoming);
    }

    private string Incoming => Path.Combine(_root, "incoming");

    /// <summary>The place of a file. The name comes from the database, but nothing but our own names ever becomes a path.</summary>
    private string PathOf(string name)
        => name.Length == 32 && name.All(char.IsAsciiHexDigitLower) ? Path.Combine(_root, name[..2], name) : throw new ArgumentException("Not the name of a picture.", nameof(name));

    /// <summary>Takes a .matpixel file in and checks it. The caller gives it its place (<see cref="Keep"/>) or throws it away (<see cref="Drop"/>).</summary>
    public async Task<(IncomingFile? File, IncomingProblem Problem)> ReceiveAsync(Stream body, CancellationToken ct)
    {
        var path = Path.Combine(Incoming, Guid.NewGuid().ToString("N"));
        try
        {
            await using (var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None, 128 * 1024, FileOptions.Asynchronous))
            {
                if (!await CopyAsync(body, file, MaxFile, ct))
                {
                    file.Close();
                    Drop(path);
                    return (null, IncomingProblem.TooLarge);
                }
            }

            var small = path + ".small";
            if (Inspect(path, small) is not var (width, height, hasSmall))
            {
                Drop(path);
                return (null, IncomingProblem.Unreadable);
            }

            return (new IncomingFile(path, new FileInfo(path).Length, width, height, hasSmall), IncomingProblem.None);
        }
        catch
        {
            Drop(path);
            throw;
        }
    }

    /// <summary>Copies at most <paramref name="max"/> bytes; false when there are more.</summary>
    private static async Task<bool> CopyAsync(Stream from, Stream to, long max, CancellationToken ct)
    {
        var buffer = new byte[128 * 1024];
        long total = 0;
        int read;
        while ((read = await from.ReadAsync(buffer, ct)) > 0)
        {
            total += read;
            if (total > max)
            {
                return false;
            }

            await to.WriteAsync(buffer.AsMemory(0, read), ct);
        }

        return true;
    }

    /// <summary>Is this a .matpixel file (an OpenRaster archive with matpixel.json)? Its size in pixels, and its small picture beside it when it has one.</summary>
    private static (int Width, int Height, bool HasSmall)? Inspect(string path, string small)
    {
        try
        {
            using var file = File.OpenRead(path);
            if (!FewEntries(file))
            {
                return null;
            }

            using var zip = new ZipArchive(file, ZipArchiveMode.Read);
            if (zip.GetEntry("matpixel.json") is null || zip.GetEntry(Mixed) is not { } mixed || zip.GetEntry("mimetype") is not { } kind)
            {
                return null;
            }

            var mime = new byte[16];
            using (var stream = kind.Open())
            {
                if (stream.ReadAtLeast(mime, mime.Length, throwOnEndOfStream: false) < mime.Length || Encoding.ASCII.GetString(mime) != "image/openraster")
                {
                    return null;
                }
            }

            if (PngSize(mixed) is not var (width, height))
            {
                return null;
            }

            return (width, height, zip.GetEntry("Thumbnails/thumbnail.png") is { } thumbnail && TakeSmall(thumbnail, small));
        }
        catch (Exception ex) when (ex is InvalidDataException or EndOfStreamException or NotSupportedException or ArgumentException)
        {
            return null;
        }
    }

    /// <summary>Reads the end of the archive: how many entries it says it has. An archive of ours is small enough for the old format (no ZIP64).</summary>
    private static bool FewEntries(FileStream file)
    {
        var length = (int)Math.Min(file.Length, 22 + ushort.MaxValue);
        var tail = new byte[length];
        file.Seek(-length, SeekOrigin.End);
        file.ReadExactly(tail);
        file.Position = 0;
        for (var i = length - 22; i >= 0; i--)
        {
            if (BinaryPrimitives.ReadUInt32LittleEndian(tail.AsSpan(i)) == 0x06054b50)
            {
                // the length of the directory too: what it says about the entries need not be true
                return BinaryPrimitives.ReadUInt16LittleEndian(tail.AsSpan(i + 10)) is > 0 and <= MaxEntries && BinaryPrimitives.ReadUInt32LittleEndian(tail.AsSpan(i + 12)) <= 4 * 1024 * 1024;
            }
        }

        return false;
    }

    private static (int Width, int Height)? PngSize(ZipArchiveEntry entry)
    {
        var head = new byte[24];
        using var stream = entry.Open();
        return stream.ReadAtLeast(head, head.Length, throwOnEndOfStream: false) == head.Length ? PngSize(head) : null;
    }

    /// <summary>Width and height from the first 24 bytes of a PNG; null when it is none.</summary>
    public static (int Width, int Height)? PngSize(ReadOnlySpan<byte> head)
    {
        if (head.Length < 24 || !head[..8].SequenceEqual(PngMark))
        {
            return null;
        }

        var width = BinaryPrimitives.ReadInt32BigEndian(head[16..]);
        var height = BinaryPrimitives.ReadInt32BigEndian(head[20..]);
        return width is > 0 and <= 100_000 && height is > 0 and <= 100_000 ? (width, height) : null;
    }

    private static bool TakeSmall(ZipArchiveEntry entry, string path)
    {
        var buffer = new byte[MaxSmall + 1];
        using var stream = entry.Open();
        var length = stream.ReadAtLeast(buffer, buffer.Length, throwOnEndOfStream: false);
        if (length > MaxSmall || TypeOf(buffer.AsSpan(0, length)) is null)
        {
            return false;
        }

        File.WriteAllBytes(path, buffer.AsSpan(0, length));
        return true;
    }

    /// <summary><c>image/png</c> or <c>image/jpeg</c> by the first bytes, null for anything else.</summary>
    public static string? TypeOf(ReadOnlySpan<byte> bytes)
        => PngSize(bytes) is not null ? "image/png" : bytes.Length > 4 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF ? "image/jpeg" : null;

    /// <summary>Gives a checked file its place and answers its name.</summary>
    public string Keep(IncomingFile file)
    {
        var name = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
        var path = PathOf(name);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        if (file.HasSmall)
        {
            File.Move(file.Path + ".small", path + ".small");
        }

        File.Move(file.Path, path);
        return name;
    }

    public static void Drop(IncomingFile file) => Drop(file.Path);

    private static void Drop(string path)
    {
        File.Delete(path);
        File.Delete(path + ".small");
    }

    /// <summary>A second file with the same content (an older version that counts again), with what lies beside it.</summary>
    public string Copy(string name)
    {
        var copy = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
        var (from, to) = (PathOf(name), PathOf(copy));
        Directory.CreateDirectory(Path.GetDirectoryName(to)!);
        foreach (var beside in new[] { ".small", ".view", string.Empty })
        {
            if (File.Exists(from + beside))
            {
                File.Copy(from + beside, to + beside);
            }
        }

        return copy;
    }

    public void Delete(IEnumerable<string> names)
    {
        foreach (var path in names.Select(PathOf))
        {
            File.Delete(path);
            File.Delete(path + ".small");
            File.Delete(path + ".view");
        }
    }

    /// <summary>The small or the larger picture beside a file: false when it is no PNG or JPEG.</summary>
    public async Task<bool> PutBesideAsync(string name, bool small, byte[] picture, CancellationToken ct)
    {
        if (TypeOf(picture) is null || !File.Exists(PathOf(name)))
        {
            return false;
        }

        var path = PathOf(name) + (small ? ".small" : ".view");
        var part = path + "." + Guid.NewGuid().ToString("N");
        await File.WriteAllBytesAsync(part, picture, ct);
        File.Move(part, path, overwrite: true);
        return true;
    }

    /// <summary>The file itself, null when it is not there.</summary>
    public FileStream? Open(string name) => OpenPath(PathOf(name));

    /// <summary>The small picture with its type, null when there is none.</summary>
    public (Stream Stream, string Type)? OpenSmall(string name) => Typed(PathOf(name) + ".small");

    /// <summary>What somebody with a link sees: the larger picture of the editor, else the whole picture of the file.</summary>
    public (Stream Stream, string Type)? OpenView(string name) => Typed(PathOf(name) + ".view") ?? (OpenMixed(name) is { } mixed ? (mixed.Stream, "image/png") : null);

    /// <summary>The picture in full size, all layers mixed (it is in every file).</summary>
    public (Stream Stream, long Length)? OpenMixed(string name)
    {
        if (OpenPath(PathOf(name)) is not { } file)
        {
            return null;
        }

        try
        {
            var zip = new ZipArchive(file, ZipArchiveMode.Read);
            if (zip.GetEntry(Mixed) is { } entry)
            {
                return (new EntryStream(entry.Open(), zip), entry.Length);
            }

            zip.Dispose();
        }
        catch (InvalidDataException)
        {
            file.Dispose();
        }

        return null;
    }

    private static (Stream, string)? Typed(string path)
    {
        if (OpenPath(path) is not { } file)
        {
            return null;
        }

        var head = new byte[24];
        var type = TypeOf(head.AsSpan(0, file.ReadAtLeast(head, head.Length, throwOnEndOfStream: false)));
        file.Position = 0;
        if (type is null)
        {
            file.Dispose();
            return null;
        }

        return (file, type);
    }

    private static FileStream? OpenPath(string path)
    {
        try
        {
            return new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete, 128 * 1024, FileOptions.Asynchronous | FileOptions.SequentialScan);
        }
        catch (Exception ex) when (ex is FileNotFoundException or DirectoryNotFoundException)
        {
            return null;
        }
    }

    /// <summary>What was left over when a request ended in the middle.</summary>
    public int CleanUp(DateTime before)
    {
        var old = Directory.EnumerateFiles(Incoming).Where(f => File.GetLastWriteTimeUtc(f) < before).ToList();
        old.ForEach(File.Delete);
        return old.Count;
    }

    /// <summary>An entry of an archive that closes the archive with it.</summary>
    private sealed class EntryStream(Stream entry, ZipArchive zip) : Stream
    {
        public override bool CanRead => true;

        public override bool CanSeek => false;

        public override bool CanWrite => false;

        public override long Length => throw new NotSupportedException();

        public override long Position
        {
            get => throw new NotSupportedException();
            set => throw new NotSupportedException();
        }

        public override int Read(byte[] buffer, int offset, int count) => entry.Read(buffer, offset, count);

        public override int Read(Span<byte> buffer) => entry.Read(buffer);

        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) => entry.ReadAsync(buffer, cancellationToken);

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) => entry.ReadAsync(buffer, offset, count, cancellationToken);

        public override void Flush()
        {
        }

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                entry.Dispose();
                zip.Dispose();
            }

            base.Dispose(disposing);
        }
    }
}
