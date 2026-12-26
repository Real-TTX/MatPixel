using MatPixel.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace MatPixel.Data;

/// <summary>
/// The database (PostgreSQL). Tables are PascalCase and singular, the key is always <c>Id</c> (BIGINT), every record has CreateDate, CreateUserId, UpdateDate and UpdateUserId
/// (filled in <see cref="SaveChangesAsync(bool, CancellationToken)"/>), and a record with an <c>UpdateState</c> is deleted softly (0 = deleted, 1 = created, 2 = updated).
/// </summary>
public sealed class AppDbContext(DbContextOptions<AppDbContext> options, CurrentUser? current = null) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();

    public DbSet<UserSession> Sessions => Set<UserSession>();

    public DbSet<SystemSetting> SystemSettings => Set<SystemSetting>();

    public DbSet<Picture> Pictures => Set<Picture>();

    public DbSet<PictureVersion> PictureVersions => Set<PictureVersion>();

    public DbSet<PictureLink> PictureLinks => Set<PictureLink>();

    public DbSet<UserDevice> Devices => Set<UserDevice>();

    public DbSet<EditSession> EditSessions => Set<EditSession>();

    public DbSet<PasswordReset> PasswordResets => Set<PasswordReset>();

    /// <summary>
    /// The sessions of a soft-deleted user are never read on their own: every query reaches them through their user, so the hint of EF Core about required ends with a
    /// query filter says nothing here.
    /// </summary>
    protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
        => optionsBuilder.ConfigureWarnings(w => w.Ignore(CoreEventId.PossibleIncorrectRequiredNavigationWithQueryFilterInteractionWarning));

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<User>(e =>
        {
            e.ToTable("User");
            e.HasIndex(x => x.Email).IsUnique();
            e.Property(x => x.Email).HasMaxLength(254);
            e.Property(x => x.DisplayName).HasMaxLength(120);
            e.Property(x => x.TimeZone).HasMaxLength(64);
            e.Property(x => x.Language).HasMaxLength(5);
            e.Property(x => x.Theme).HasMaxLength(10);
            e.Property(x => x.Scheme).HasMaxLength(10);
            e.Property(x => x.ExternalSubject).HasMaxLength(200);
            e.HasIndex(x => x.ExternalSubject).IsUnique().HasFilter("\"ExternalSubject\" IS NOT NULL");
            e.HasQueryFilter(x => x.UpdateState != SoftEntity.Deleted);
        });

        b.Entity<UserSession>(e =>
        {
            e.ToTable("UserSession");
            e.HasIndex(x => x.Token).IsUnique();
            e.HasIndex(x => x.UserId);
            e.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.UserAgent).HasMaxLength(300);
            e.Property(x => x.IpAddress).HasMaxLength(64);
            e.Property(x => x.IdentitySessionId).HasMaxLength(200);
            e.HasIndex(x => x.IdentitySessionId);
        });

        b.Entity<SystemSetting>(e =>
        {
            e.ToTable("SystemSetting");
            e.Property(x => x.PublicUrl).HasMaxLength(300);
            e.Property(x => x.MailHost).HasMaxLength(200);
            e.Property(x => x.MailPort).HasDefaultValue(587);
            e.Property(x => x.MailSecurity).HasMaxLength(10).HasDefaultValue("starttls");
            e.Property(x => x.MailUserName).HasMaxLength(200);
            e.Property(x => x.MailFromAddress).HasMaxLength(254);
            e.Property(x => x.MailFromName).HasMaxLength(120);
        });

        b.Entity<Picture>(e =>
        {
            e.ToTable("Picture");
            e.HasIndex(x => x.Key).IsUnique();
            e.HasIndex(x => new { x.UserId, x.SavedDate });
            e.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.Key).HasMaxLength(22);
            e.Property(x => x.Name).HasMaxLength(200);
        });

        b.Entity<PictureVersion>(e =>
        {
            e.ToTable("PictureVersion");
            e.HasIndex(x => new { x.PictureId, x.Number }).IsUnique();
            e.HasOne(x => x.Picture).WithMany(x => x.Versions).HasForeignKey(x => x.PictureId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.File).HasMaxLength(32);
            e.Property(x => x.Device).HasMaxLength(80);
        });

        b.Entity<PictureLink>(e =>
        {
            e.ToTable("PictureLink");
            e.HasIndex(x => x.Token).IsUnique();
            e.HasOne(x => x.Picture).WithOne(x => x.Link).HasForeignKey<PictureLink>(x => x.PictureId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.Token).HasMaxLength(43);
        });

        b.Entity<UserDevice>(e =>
        {
            e.ToTable("UserDevice");
            e.HasIndex(x => x.KeyHash).IsUnique();
            e.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.KeyHash).HasMaxLength(64);
            e.Property(x => x.Client).HasMaxLength(40);
            e.Property(x => x.DeviceName).HasMaxLength(80);
            e.Property(x => x.LastIpAddress).HasMaxLength(64);
        });

        b.Entity<EditSession>(e =>
        {
            e.ToTable("EditSession");
            e.HasIndex(x => x.TokenHash).IsUnique();
            e.HasIndex(x => x.ExpiresDate);
            e.Property(x => x.TokenHash).HasMaxLength(64);
            e.Property(x => x.Consumer).HasMaxLength(100);
            e.Property(x => x.App).HasMaxLength(60);
            e.Property(x => x.FileName).HasMaxLength(200);
            e.Property(x => x.Title).HasMaxLength(200);
            e.Property(x => x.Place).HasMaxLength(200);
            e.Property(x => x.ContentUrl).HasMaxLength(2000);
            e.Property(x => x.SaveUrl).HasMaxLength(2000);
            e.Property(x => x.Saves).HasMaxLength(20);
            e.Property(x => x.ReturnUrl).HasMaxLength(2000);
            e.Property(x => x.PersonName).HasMaxLength(120);
        });

        b.Entity<PasswordReset>(e =>
        {
            e.ToTable("PasswordReset");
            e.HasIndex(x => x.TokenHash).IsUnique();
            e.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.TokenHash).HasMaxLength(64);
        });
    }

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        Stamp();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        Stamp();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    /// <summary>Fills the audit columns, and turns the delete of a soft record into UpdateState 0.</summary>
    private void Stamp()
    {
        var now = DateTime.UtcNow;
        var user = current?.Id;
        foreach (var entry in ChangeTracker.Entries<Entity>().ToList())
        {
            var entity = entry.Entity;
            if (entry.State == EntityState.Deleted && entity is SoftEntity soft)
            {
                entry.State = EntityState.Modified;
                soft.UpdateState = SoftEntity.Deleted;
            }

            switch (entry.State)
            {
                case EntityState.Added:
                    if (entity.CreateDate == default)
                    {
                        entity.CreateDate = now;
                    }

                    entity.CreateUserId ??= user;
                    entity.UpdateDate = now;
                    entity.UpdateUserId = user ?? entity.CreateUserId;
                    break;
                case EntityState.Modified:
                    entity.UpdateDate = now;
                    entity.UpdateUserId = user ?? entity.UpdateUserId;
                    if (entity is SoftEntity { UpdateState: not SoftEntity.Deleted } updated)
                    {
                        updated.UpdateState = SoftEntity.Updated;
                    }

                    break;
            }
        }
    }
}

/// <summary>For <c>dotnet ef migrations add</c>: no database is needed to create a migration.</summary>
public sealed class DesignTimeFactory : IDesignTimeDbContextFactory<AppDbContext>
{
    public AppDbContext CreateDbContext(string[] args)
        => new(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql("Host=localhost;Database=matpixel;Username=matpixel;Password=matpixel").Options);
}
