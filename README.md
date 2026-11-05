# ShareTracker

ShareTracker is a personal Google Drive sharing desk: upload a file, choose how its link works, save the share in one workspace, and keep the context and access controls close at hand.

> Upload once. Share with context. Keep control.

## What it does today

- Uploads a local file directly to your Google Drive.
- Creates a non-searchable “anyone with the link” share link.
- Lets you choose Viewer, Protected viewer, Commenter, or Editor access.
- Supports protected viewing, which asks Google Drive to disable normal download, print, and copy controls for readers.
- Detects the same file contents before upload, even if its filename changed.
- Saves each share in exactly one workspace, such as General or Job applications.
- Stores a visible note alongside each share, such as `Acme — product designer application`.
- Lets you copy links, change public access, revoke a public link, and remove a revoked record from the local register.

## The sharing model

```text
Local file
  → Google Drive upload
  → choose public-link permission
  → save in one workspace
  → copy link and retain context
```

Revoking a link removes its public Google Drive permission. It does **not** delete the file from Google Drive.

## Current boundaries

This is an early, local-first version:

- Files are stored in the Google account you connect; ShareTracker does not store file contents.
- Workspaces, notes, and the sharing register currently live in this browser’s local storage. They do not yet sync across devices.
- The Google OAuth setup is currently intended for local development and approved test users.
- “Protected viewer” reduces ordinary download, print, and copy options in Google Drive, but cannot prevent screenshots or manual reproduction of content.

## Run locally

### 1. Create Google OAuth credentials

Google needs an OAuth client ID to know that this page is allowed to request access to your Drive. The client ID identifies the app; it is not a password.

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project called `ShareTracker`.
2. Enable the **Google Drive API** in **APIs & Services → Library**.
3. Configure the OAuth consent screen, choose External, add yourself as a test user, and request the `drive.file` scope.
4. Create an OAuth client ID for a **Web application**.
5. Add `http://localhost:8000` under **Authorized JavaScript origins**.

### 2. Add your local configuration

Copy `config.example.js` to `config.js`, then paste your Google OAuth client ID between the quotes.

`config.js` is intentionally ignored by Git. Never put a Google OAuth client secret in browser code or commit it to a repository.

### 3. Start the local app

From this folder, run:

```bash
node server.js
```

Then open [http://localhost:8000](http://localhost:8000).

## Security choices

- Uses Google’s narrow `drive.file` permission instead of broad access to every Drive file.
- Applies protected-view restrictions before creating a public link.
- Treats revocation as access removal, not file deletion.
- Keeps local configuration out of Git through `.gitignore`.

## Next steps

- Persistent user accounts and records
- Secure production Google OAuth setup
- Vercel deployment
- Privacy Policy and Terms of Service
- Public beta and browser-extension workflow
