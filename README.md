# ShareTracker — first working flow

This is the smallest useful version of ShareTracker: choose a local file, upload it to your Google Drive, make it **anyone with the link can view**, and copy the resulting link.

Before uploading, choose one of four public-link permissions: viewer, protected viewer (Google hides download/print/copy controls), commenter, or editor. Be particularly careful with editor: anyone who receives that link can change the real Drive file.

## What this version deliberately does not do

- Keep sharing notes or a history
- Let you change/revoke sharing after creation
- Work as a browser extension
- Store files on a ShareTracker server (the file goes directly from your browser to Google Drive)

## One-time Google setup

Google needs to know that this page is allowed to ask for access to *your* Drive. This is called an **OAuth client ID**. It identifies the application; it is not a password or secret.

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project called `ShareTracker`.
2. In **APIs & Services → Library**, enable **Google Drive API**.
3. Configure the **OAuth consent screen**. Choose External, select yourself as a test user, and add the `drive.file` scope.
4. In **Credentials**, create an **OAuth client ID** for a **Web application**.
5. Add the exact address where this app will run to **Authorized JavaScript origins**: `http://localhost:8000`.
6. Copy `config.example.js` to `config.js`, then paste the client ID into `config.js`. This local configuration file is intentionally excluded from GitHub.
7. Serve this folder locally—do not open `index.html` directly, because Google sign-in requires a web address. In Terminal, from this folder, run `node server.js`, then open `http://localhost:8000`.

After that, choose a file, click the button, approve Google’s permission screen, then copy the generated link.

## Why Google asks for permission

The app requests `drive.file`: permission to create and manage files that ShareTracker creates or that you choose with the app. It needs that permission to upload the file and change its sharing setting.

## Important privacy limitation

“Anyone with the link can view” makes the file available to every person who obtains that link. It is excellent for the intended first flow, but is not appropriate for confidential files.
