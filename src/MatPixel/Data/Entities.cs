namespace MatPixel.Data;

/// <summary>What every record has: an Id (BIGINT) and who created and changed it, and when (the columns are filled by <see cref="AppDbContext"/>).</summary>
public abstract class Entity
{
    public long Id { get; set; }

    public DateTime CreateDate { get; set; }

    public long? CreateUserId { get; set; }

    public DateTime UpdateDate { get; set; }

    public long? UpdateUserId { get; set; }
}

/// <summary>A record that supports soft delete: 0 = deleted, 1 = created, 2 = updated. A deleted record is hidden by a query filter.</summary>
public abstract class SoftEntity : Entity
{
    public const short Deleted = 0;
    public const short Created = 1;
    public const short Updated = 2;

    public short UpdateState { get; set; } = Created;
}

public enum UserRole
{
    Admin = 1,
    User = 2,
}

public sealed class User : SoftEntity
{
    /// <summary>The address to sign in with; unique, stored in lower case.</summary>
    public string Email { get; set; } = string.Empty;

    public string DisplayName { get; set; } = string.Empty;

    public string PasswordHash { get; set; } = string.Empty;

    public UserRole Role { get; set; } = UserRole.User;

    public bool IsActive { get; set; } = true;

    /// <summary>The IANA time zone dates are shown in.</summary>
    public string TimeZone { get; set; } = "Europe/Berlin";

    /// <summary>The language of the interface: en or de; empty = the language of the browser.</summary>
    public string Language { get; set; } = string.Empty;

    public int FailedLogins { get; set; }

    public DateTime? LockoutUntil { get; set; }

    public DateTime? LastLoginDate { get; set; }

    /// <summary>system, light or dark.</summary>
    public string Theme { get; set; } = "system";

    /// <summary>standard, paper, contrast or oled.</summary>
    public string Scheme { get; set; } = "standard";

    /// <summary>The person of MatIdentity (the claim <c>sub</c>) this account is linked with; null = a local account only.</summary>
    public string? ExternalSubject { get; set; }

    /// <summary>The settings of the editor (tools, colours, arrangement) as the page sent them: JSON, at most 64 KB; null = none yet.</summary>
    public string? EditorSettings { get; set; }

    public DateTime? EditorSettingsDate { get; set; }
}

/// <summary>A signed-in browser. The cookie carries the <see cref="Token"/>; the session lives in the database.</summary>
public sealed class UserSession : Entity
{
    public Guid Token { get; set; } = Guid.NewGuid();

    public long UserId { get; set; }

    public User? User { get; set; }

    public DateTime LastSeenDate { get; set; }

    public DateTime ExpiresDate { get; set; }

    public bool IsRevoked { get; set; }

    public string? UserAgent { get; set; }

    public string? IpAddress { get; set; }

    /// <summary>The ID token of a sign-in through MatIdentity (for the sign-out there); null for a local sign-in. A secret: never exported.</summary>
    public string? IdentityToken { get; set; }

    /// <summary>The session of MatIdentity (the claim <c>sid</c>) this session started with: the back-channel logout ends it by this.</summary>
    public string? IdentitySessionId { get; set; }
}

/// <summary>The few settings of the whole installation (one row, Id 1).</summary>
public sealed class SystemSetting : Entity
{
    /// <summary>Whether anyone may create an account. Closed until an administrator opens it (Administration → System): the first account of an installation can always
    /// sign up (it becomes the administrator), after it the administrators create the accounts.</summary>
    public bool RegistrationOpen { get; set; }

    /// <summary>How many MB the pictures of one account may take, with their versions and the trash; 0 = no limit.</summary>
    public int SpacePerUserMb { get; set; }

    /// <summary>The address people reach MatPixel under, for the links in mails; empty = the address of the request.</summary>
    public string? PublicUrl { get; set; }

    public string? MailHost { get; set; }

    public int MailPort { get; set; } = 587;

    /// <summary>none, starttls or tls.</summary>
    public string MailSecurity { get; set; } = "starttls";

    public string? MailUserName { get; set; }

    /// <summary>The password of the mail server, protected with the keys in the volume. Never shown and never exported.</summary>
    public string? MailPasswordProtected { get; set; }

    public string? MailFromAddress { get; set; }

    public string? MailFromName { get; set; }
}

/// <summary>
/// A picture somebody keeps here (docs/SERVER.md): a .matpixel file with its versions. With version 0 it is only announced (somebody chose a name, nothing is written yet);
/// with a <see cref="TrashDate"/> it lies in the trash and goes after thirty days.
/// </summary>
public sealed class Picture : Entity
{
    public long UserId { get; set; }

    public User? User { get; set; }

    /// <summary>22 letters nobody can guess: the id of the picture outside of the database.</summary>
    public string Key { get; set; } = string.Empty;

    /// <summary>The name without an ending.</summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>The number of the version that counts; every save makes a new one.</summary>
    public int Version { get; set; }

    public long Size { get; set; }

    public int Width { get; set; }

    public int Height { get; set; }

    /// <summary>When it was saved last.</summary>
    public DateTime SavedDate { get; set; }

    public DateTime? TrashDate { get; set; }

    public List<PictureVersion> Versions { get; set; } = [];

    public PictureLink? Link { get; set; }
}

/// <summary>One saved state of a picture: a file in the volume with its small picture and the larger one beside it.</summary>
public sealed class PictureVersion : Entity
{
    public long PictureId { get; set; }

    public Picture? Picture { get; set; }

    public int Number { get; set; }

    /// <summary>The name of the file below /data/pictures (32 hex digits).</summary>
    public string File { get; set; } = string.Empty;

    public long Size { get; set; }

    public int Width { get; set; }

    public int Height { get; set; }

    /// <summary>The program that saved it ("PC of Lena"); null = the browser.</summary>
    public string? Device { get; set; }

    /// <summary>Changes whenever the small picture does (it comes after the file); 0 = there is none.</summary>
    public int Small { get; set; }
}

/// <summary>The link to a picture: whoever has the address sees the picture as it was saved last.</summary>
public sealed class PictureLink : Entity
{
    public long PictureId { get; set; }

    public Picture? Picture { get; set; }

    public string Token { get; set; } = string.Empty;

    public bool Download { get; set; } = true;

    public DateTime? UntilDate { get; set; }

    public int Views { get; set; }
}

/// <summary>A program somebody connected (MatPlatform, "Devices"). Of its key only the hash is here.</summary>
public sealed class UserDevice : Entity
{
    public long UserId { get; set; }

    public User? User { get; set; }

    public string KeyHash { get; set; } = string.Empty;

    public string Client { get; set; } = string.Empty;

    public string DeviceName { get; set; } = string.Empty;

    public DateTime? LastUsedDate { get; set; }

    public string? LastIpAddress { get; set; }
}

/// <summary>A picture of another app that is being edited here (docs/EDIT.md). The id in the address of the page is only here as its hash.</summary>
public sealed class EditSession : Entity
{
    public string TokenHash { get; set; } = string.Empty;

    /// <summary>The id of the app the binding belongs to.</summary>
    public string Consumer { get; set; } = string.Empty;

    public string App { get; set; } = string.Empty;

    public string FileName { get; set; } = string.Empty;

    public string Title { get; set; } = string.Empty;

    public string Place { get; set; } = string.Empty;

    public string ContentUrl { get; set; } = string.Empty;

    public string SaveUrl { get; set; } = string.Empty;

    /// <summary>The token for the other app, protected with the keys in the volume.</summary>
    public string AccessTokenProtected { get; set; } = string.Empty;

    /// <summary>jpg, png or both, with a comma.</summary>
    public string Saves { get; set; } = string.Empty;

    public string? ReturnUrl { get; set; }

    public string? PersonName { get; set; }

    public DateTime ExpiresDate { get; set; }
}

/// <summary>A link for a new password that went out by mail: good once and for one hour. Only its hash is here.</summary>
public sealed class PasswordReset : Entity
{
    public long UserId { get; set; }

    public User? User { get; set; }

    public string TokenHash { get; set; } = string.Empty;

    public DateTime ExpiresDate { get; set; }
}
