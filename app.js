const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

const fileInput = document.querySelector("#file-input");
const dropZone = document.querySelector("#drop-zone");
const fileName = document.querySelector("#file-name");
const uploadButton = document.querySelector("#upload-button");
const connectionStatus = document.querySelector("#connection-status");
const helperText = document.querySelector("#helper-text");
const result = document.querySelector("#result");
const shareLink = document.querySelector("#share-link");
const copyButton = document.querySelector("#copy-button");
const openDriveLink = document.querySelector("#open-drive-link");
const duplicateNotice = document.querySelector("#duplicate-notice");
const duplicateDetails = document.querySelector("#duplicate-details");
const useExistingLink = document.querySelector("#use-existing-link");
const uploadAnyway = document.querySelector("#upload-anyway");
const recentHistory = document.querySelector("#recent-history");
const historyList = document.querySelector("#history-list");
const historyHeading = document.querySelector("#history-heading");
const workspaceKicker = document.querySelector("#workspace-kicker");
const permissionSelect = document.querySelector("#permission-select");
const permissionDescription = document.querySelector("#permission-description");
const editorWarning = document.querySelector("#editor-warning");
const deleteEntryDialog = document.querySelector("#delete-entry-dialog");
const skipDeleteWarning = document.querySelector("#skip-delete-warning");
const confirmDeleteEntry = document.querySelector("#confirm-delete-entry");
const workspaceSelect = document.querySelector("#workspace-select");
const workspaceButtons = document.querySelector("#workspace-buttons");
const recentActivity = document.querySelector("#recent-activity");
const recentList = document.querySelector("#recent-list");
const createWorkspaceDialog = document.querySelector("#create-workspace-dialog");
const createWorkspaceForm = document.querySelector("#create-workspace-form");
const workspaceName = document.querySelector("#workspace-name");
const workspaceFormError = document.querySelector("#workspace-form-error");
const cancelCreateWorkspace = document.querySelector("#cancel-create-workspace");
const workspaceRegisterDialog = document.querySelector("#workspace-register-dialog");
const closeWorkspace = document.querySelector("#close-workspace");
const noteInput = document.querySelector("#note-input");
const noteDialog = document.querySelector("#note-dialog");
const noteForm = document.querySelector("#note-form");
const noteEditor = document.querySelector("#note-editor");
const cancelNote = document.querySelector("#cancel-note");
const deleteNote = document.querySelector("#delete-note");
const HISTORY_KEY = "sharetracker-upload-history-v1";
const SKIP_DELETE_WARNING_KEY = "sharetracker-skip-delete-entry-warning-v1";
const WORKSPACES_KEY = "sharetracker-workspaces-v1";
// Entries the user deleted, remembered so another device's copy cannot bring them back.
const DELETED_KEY = "sharetracker-deleted-entries-v1";
// The master copy of the register lives in this file in the user's own Google Drive.
const REGISTER_FILE_NAME = "ShareTracker register.json";
const syncButton = document.querySelector("#sync-button");

const SHARING_OPTIONS = {
  viewer: { role: "reader", label: "Anyone with the link can view", description: "Best for sharing a document that people only need to read." },
  "protected-viewer": { role: "reader", label: "View — no download, print, or copy", description: "Google will hide download, print, and copy controls for viewers. It cannot prevent screenshots or manual copying.", restrictDownloads: true },
  commenter: { role: "commenter", label: "Anyone with the link can comment", description: "Useful when you want feedback without allowing people to edit the file itself." },
  editor: { role: "writer", label: "Anyone with the link can edit", description: "Use only for intentional collaboration on a non-sensitive file." },
};

let selectedFile;
let accessToken;
let tokenClient;
let duplicateRecord;
let afterAuthorization;
let entryPendingDeletion;
let selectedWorkspaceId = null;
let chosenUploadWorkspaceId = "general";
let readyForNextFile = false;
let recordBeingNoted;
let syncQueue = Promise.resolve();
let syncTimer;

// config.js exists only on a developer's machine (it is kept out of Git), so only ask for it there.
// The live site gets its client ID from /api/runtime-config instead.
function loadLocalConfiguration() {
  if (!["localhost", "127.0.0.1"].includes(location.hostname)) return Promise.resolve();
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "config.js";
    script.onload = resolve;
    script.onerror = resolve;
    document.head.append(script);
  });
}

async function loadGoogleConfiguration() {
  await loadLocalConfiguration();
  if (!window.SHARETRACKER_GOOGLE_CLIENT_ID) {
    try {
      const response = await fetch("/api/runtime-config");
      if (response.ok) {
        const configuration = await response.json();
        window.SHARETRACKER_GOOGLE_CLIENT_ID = configuration.googleClientId || "";
      }
    } catch {
      // Local development continues to use the ignored config.js file.
    }
  }

  if (window.SHARETRACKER_GOOGLE_CLIENT_ID) {
    setSyncStatus("local");
    initialiseTokenClient();
  } else {
    setMessage("Google Drive connection is not configured for this environment.", true);
  }
  updateButton();
}

function setMessage(message, isError = false) {
  helperText.textContent = message;
  helperText.classList.toggle("error", isError);
}

function updateButton() {
  if (!window.SHARETRACKER_GOOGLE_CLIENT_ID) {
    uploadButton.textContent = "Add your Google client ID first";
    uploadButton.disabled = true;
    return;
  }

  uploadButton.hidden = Boolean(duplicateRecord);
  uploadButton.disabled = !selectedFile && !readyForNextFile;
  if (readyForNextFile) {
    uploadButton.textContent = "Choose another file";
  } else {
    uploadButton.textContent = accessToken ? "Upload and create link" : "Connect Google Drive to continue";
  }
}

async function chooseFile(file) {
  if (!file) return;
  selectedFile = file;
  readyForNextFile = false;
  fileName.textContent = `${file.name} · ${formatBytes(file.size)}`;
  dropZone.classList.add("has-file");
  result.hidden = true;
  duplicateNotice.hidden = true;
  duplicateRecord = undefined;
  setMessage("Checking whether you have uploaded this exact file before…");
  updateButton();

  const fingerprint = await createFingerprint(file);
  // The fingerprint lives only while this file is selected; the history stores it after upload.
  selectedFile = { file, fingerprint };
  duplicateRecord = getHistory().find((record) => record.fingerprint === fingerprint && record.status !== "revoked");

  if (duplicateRecord) {
    const existingPermission = duplicateRecord.sharing || SHARING_OPTIONS.viewer.label;
    duplicateDetails.textContent = `Uploaded as “${duplicateRecord.name}” on ${formatDate(duplicateRecord.uploadedAt)}. Its existing link is set to: ${existingPermission}.`;
    duplicateNotice.hidden = false;
    setMessage("We found the same file in your ShareTracker history. Choose whether to reuse its link or upload another copy.");
  } else {
    setMessage("Ready when you are. The link will allow anyone who has it to view this file.");
  }
  updateButton();
}

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function initialiseTokenClient() {
  if (!window.google?.accounts?.oauth2) {
    setTimeout(initialiseTokenClient, 100);
    return;
  }

  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: window.SHARETRACKER_GOOGLE_CLIENT_ID,
    scope: DRIVE_SCOPE,
    callback: async (response) => {
      if (response.error) {
        setMessage(`Google did not connect: ${response.error}`, true);
        return;
      }
      accessToken = response.access_token;
      updateButton();
      syncRegister();
      const task = afterAuthorization;
      afterAuthorization = undefined;
      if (task) await task();
    },
  });
}

async function uploadSelectedFile() {
  if (!selectedFile || !accessToken) return;

  uploadButton.disabled = true;
  uploadButton.textContent = "Uploading…";
  setMessage("Uploading your file and creating its view link…");

  let uploadSucceeded = false;
  try {
    const file = await createDriveFile(selectedFile.file);
    const sharing = SHARING_OPTIONS[permissionSelect.value];
    // Keep the file private until its chosen protection has succeeded.
    if (sharing.restrictDownloads) await setDownloadRestriction(file.id);
    const permission = await applyLinkPermission(file.id, sharing.role);

    // This is a stable Drive viewing URL and avoids an extra request for webViewLink.
    const link = `https://drive.google.com/file/d/${file.id}/view?usp=sharing`;
    shareLink.value = link;
    openDriveLink.href = link;
    result.hidden = false;
    saveHistory({
      fingerprint: selectedFile.fingerprint,
      name: selectedFile.file.name,
      uploadedAt: new Date().toISOString(),
      link,
      sharing: sharing.label,
      fileId: file.id,
      anyonePermissionId: permission.id,
      status: "active",
      workspaceId: chosenUploadWorkspaceId,
      note: noteInput.value.trim(),
    });
    selectedWorkspaceId = chosenUploadWorkspaceId;
    renderHistory();
    noteInput.value = "";
    uploadSucceeded = true;
    setMessage("Done. Your link is ready to paste anywhere.");
  } catch (error) {
    console.error(error);
    setMessage(`Something went wrong: ${error.message}`, true);
  } finally {
    readyForNextFile = uploadSucceeded;
    updateButton();
  }
}

async function createDriveFile(file) {
  const boundary = `sharetracker-${crypto.randomUUID()}`;
  const metadata = JSON.stringify({ name: file.name, mimeType: file.type || "application/octet-stream" });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
    `--${boundary}\r\nContent-Type: ${file.type || "application/octet-stream"}\r\n\r\n`,
    file,
    `\r\n--${boundary}--`,
  ]);

  const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  return readResponse(response);
}

async function createFingerprint(file) {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function getHistory() {
  try {
    const history = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(history) ? history : [];
  } catch {
    return [];
  }
}

function getWorkspaces() {
  try {
    const workspaces = JSON.parse(localStorage.getItem(WORKSPACES_KEY) || "[]");
    const valid = Array.isArray(workspaces) ? workspaces.filter((workspace) => workspace?.id && workspace?.name) : [];
    return valid.some((workspace) => workspace.id === "general")
      ? valid
      : [{ id: "general", name: "General" }, ...valid];
  } catch {
    return [{ id: "general", name: "General" }];
  }
}

function saveWorkspaces(workspaces) {
  localStorage.setItem(WORKSPACES_KEY, JSON.stringify(workspaces));
  registerChanged();
}

function getDeleted() {
  try {
    const deleted = JSON.parse(localStorage.getItem(DELETED_KEY) || "[]");
    return Array.isArray(deleted) ? deleted : [];
  } catch {
    return [];
  }
}

function getWorkspaceId(record) {
  return record.workspaceId || "general";
}

function findWorkspace(id) {
  return getWorkspaces().find((workspace) => workspace.id === id);
}

function renderWorkspaces() {
  const workspaces = getWorkspaces();
  const previousValue = chosenUploadWorkspaceId;
  workspaceSelect.replaceChildren(...workspaces.map((workspace) => new Option(workspace.name, workspace.id)), new Option("+ Create workspace", "create-workspace"));
  chosenUploadWorkspaceId = workspaces.some((workspace) => workspace.id === previousValue) ? previousValue : "general";
  workspaceSelect.value = chosenUploadWorkspaceId;

  workspaceButtons.replaceChildren(...workspaces.map((workspace) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `workspace-button${selectedWorkspaceId === workspace.id ? " is-active" : ""}`;
    button.textContent = workspace.name;
    button.addEventListener("click", () => openWorkspace(workspace.id));
    return button;
  }), createWorkspaceButton());
}

function createWorkspaceButton() {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "workspace-button create-workspace-button";
  button.textContent = "+ Create workspace";
  button.addEventListener("click", showCreateWorkspaceDialog);
  return button;
}

function openWorkspace(workspaceId) {
  selectedWorkspaceId = workspaceId;
  renderHistory();
  if (!workspaceRegisterDialog.open) workspaceRegisterDialog.showModal();
}

function showCreateWorkspaceDialog() {
  workspaceFormError.hidden = true;
  workspaceName.value = "";
  createWorkspaceDialog.showModal();
  workspaceName.focus();
}

function saveHistory(newRecord) {
  const withoutSameFile = getHistory().filter((record) => record.fileId !== newRecord.fileId);
  // No cap: every share stays in the register so its public link can always be found and revoked.
  const history = [{ ...newRecord, updatedAt: new Date().toISOString() }, ...withoutSameFile];
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  registerChanged();
}

function updateHistoryRecord(fileId, changes) {
  const updatedAt = new Date().toISOString();
  const history = getHistory().map((record) => (getFileId(record) === fileId ? { ...record, ...changes, updatedAt } : record));
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  registerChanged();
}

function deleteHistoryRecord(record) {
  const fileId = getFileId(record);
  const history = getHistory().filter((candidate) => getFileId(candidate) !== fileId);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  if (fileId) localStorage.setItem(DELETED_KEY, JSON.stringify([...new Set([...getDeleted(), fileId])]));
  registerChanged();
}

// ---- Sync: keep the register in a file in the user's own Google Drive ----

function registerChanged() {
  if (!accessToken) {
    setSyncStatus("local");
    return;
  }
  // Wait a moment so several quick changes go up as one save.
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncRegister, 800);
}

function syncRegister() {
  // Run one sync at a time, in order.
  syncQueue = syncQueue.then(runSync);
  return syncQueue;
}

async function runSync() {
  if (!accessToken) return;
  setSyncStatus("syncing");
  try {
    const fileId = await findRegisterFile();
    const remote = fileId ? await downloadRegister(fileId) : {};
    const merged = mergeRegisters(readLocalRegister(), remote);
    writeLocalRegister(merged);
    await uploadRegister(fileId, merged);
    renderHistory();
    setSyncStatus("synced");
  } catch (error) {
    console.error(error);
    if (error.status === 401) {
      // Google sign-ins expire after about an hour; ask the user to reconnect.
      accessToken = undefined;
      updateButton();
    }
    setSyncStatus("error", error.message);
  }
}

function readLocalRegister() {
  return { history: getHistory(), workspaces: getWorkspaces(), deleted: getDeleted() };
}

function writeLocalRegister(register) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(register.history));
  localStorage.setItem(WORKSPACES_KEY, JSON.stringify(register.workspaces));
  localStorage.setItem(DELETED_KEY, JSON.stringify(register.deleted));
}

function recordKey(record) {
  return getFileId(record) || record.link || record.uploadedAt;
}

function recordTime(record) {
  return Date.parse(record.updatedAt || record.revokedAt || record.uploadedAt || "") || 0;
}

// Combine this browser's copy with the Drive copy, share by share: the newest version of each wins,
// and anything deleted on either side stays deleted.
function mergeRegisters(local, remote) {
  const deleted = [...new Set([...(remote.deleted || []), ...(local.deleted || [])])];
  const newest = new Map();
  for (const record of [...(remote.history || []), ...(local.history || [])]) {
    const key = recordKey(record);
    if (!key || deleted.includes(key)) continue;
    const existing = newest.get(key);
    if (!existing || recordTime(record) >= recordTime(existing)) newest.set(key, record);
  }
  // Two devices can each create a workspace with the same name. Treat them as one workspace,
  // and pick the surviving ID the same way on every device ("general", else the smallest ID) so devices agree.
  const allWorkspaces = [...(local.workspaces || []), ...(remote.workspaces || [])].filter((workspace) => workspace?.id && workspace?.name);
  const sameNameKey = (workspace) => workspace.name.trim().toLocaleLowerCase();
  const survivorByName = new Map();
  for (const workspace of allWorkspaces) {
    const current = survivorByName.get(sameNameKey(workspace));
    const wins = !current || workspace.id === "general" || (current.id !== "general" && workspace.id < current.id);
    if (wins) survivorByName.set(sameNameKey(workspace), workspace);
  }
  const workspaces = [];
  for (const workspace of allWorkspaces) {
    const survivor = survivorByName.get(sameNameKey(workspace));
    if (!workspaces.includes(survivor)) workspaces.push(survivor);
  }
  const survivorId = (id) => {
    const workspace = allWorkspaces.find((candidate) => candidate.id === id);
    return workspace ? survivorByName.get(sameNameKey(workspace)).id : id;
  };

  const history = [...newest.values()]
    .map((record) => (record.workspaceId ? { ...record, workspaceId: survivorId(record.workspaceId) } : record))
    .sort((a, b) => (Date.parse(b.uploadedAt) || 0) - (Date.parse(a.uploadedAt) || 0) || String(recordKey(a)).localeCompare(String(recordKey(b))));
  return { version: 1, history, workspaces, deleted };
}

async function findRegisterFile() {
  // The drive.file permission only lets ShareTracker see files it created, so this finds our register and nothing else.
  const query = encodeURIComponent(`name = '${REGISTER_FILE_NAME}' and trashed = false`);
  const orderBy = encodeURIComponent("modifiedTime desc");
  const response = await fetch(`https://www.googleapis.com/drive/v3/files?q=${query}&orderBy=${orderBy}&pageSize=1&fields=files(id)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await readResponse(response);
  return data.files?.[0]?.id;
}

async function downloadRegister(fileId) {
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const register = await readResponse(response);
  return register && typeof register === "object" ? register : {};
}

async function uploadRegister(fileId, register) {
  const content = JSON.stringify({ ...register, savedAt: new Date().toISOString() }, null, 2);
  if (!fileId) {
    // First sync for this Google account: create the register file, which also carries over this browser's records.
    await createDriveFile(new File([content], REGISTER_FILE_NAME, { type: "application/json" }));
    return;
  }
  const response = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media&fields=id`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: content,
  });
  await readResponse(response);
}

function setSyncStatus(state, detail) {
  const states = {
    local: { text: "Saved in this browser only", button: "Connect to sync" },
    syncing: { text: "Syncing your register…" },
    synced: { text: "Drive connected · register synced", connected: true },
    error: { text: "Register not synced", button: accessToken ? "Retry sync" : "Reconnect to sync" },
  };
  const view = states[state];
  connectionStatus.textContent = view.text;
  connectionStatus.classList.toggle("connected", Boolean(view.connected));
  syncButton.hidden = !view.button;
  if (view.button) syncButton.textContent = view.button;
  if (state === "error") setMessage(`Your register did not sync: ${detail}`, true);
}

function getFileId(record) {
  if (record.fileId) return record.fileId;
  const match = record.link?.match(/\/d\/([^/]+)/);
  return match?.[1];
}

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function renderHistory() {
  const history = getHistory();
  renderRecentActivity(history);
  renderWorkspaces();
  const workspace = findWorkspace(selectedWorkspaceId);
  recentHistory.hidden = !workspace;
  if (!workspace) return;
  workspaceKicker.textContent = "WORKSPACE";
  historyHeading.textContent = workspace.name;
  const records = history.filter((record) => getWorkspaceId(record) === workspace.id);
  if (records.length === 0) {
    const empty = document.createElement("tr");
    empty.innerHTML = `<td class="empty-workspace" colspan="6">No shares here yet. Choose “${workspace.name}” the next time you upload a file.</td>`;
    historyList.replaceChildren(empty);
    return;
  }
  historyList.replaceChildren(...records.map(createRegisterRow));
}

function renderRecentActivity(history) {
  recentActivity.hidden = history.length === 0;
  recentList.replaceChildren(...history.slice(0, 3).map((record) => {
    const button = document.createElement("button");
    const workspace = findWorkspace(getWorkspaceId(record));
    button.type = "button";
    button.className = "recent-item";
    const context = record.note ? `${record.note} · ` : "";
    button.innerHTML = `<strong>${escapeHtml(record.name)}</strong><span>${escapeHtml(context)}${escapeHtml(workspace?.name || "General")} · ${formatDate(record.uploadedAt)}</span>`;
    button.addEventListener("click", () => openWorkspace(getWorkspaceId(record)));
    return button;
  }));
}

function escapeHtml(value) {
  const element = document.createElement("span");
  element.textContent = value;
  return element.innerHTML;
}

function createRegisterRow(record) {
  const row = document.createElement("tr");
  const file = document.createElement("td");
  const note = document.createElement("td");
  const access = document.createElement("td");
  const created = document.createElement("td");
  const status = document.createElement("td");
  const actions = document.createElement("td");
  const copy = document.createElement("button");
  const open = document.createElement("a");

  file.textContent = record.name;
  const noteButton = document.createElement("button");
  noteButton.type = "button";
  noteButton.className = `note-cell${record.note ? " has-note" : ""}`;
  noteButton.textContent = record.note || "Add context";
  noteButton.addEventListener("click", () => showNoteEditor(record));
  note.append(noteButton);
  access.textContent = record.sharing || SHARING_OPTIONS.viewer.label;
  created.textContent = formatDate(record.uploadedAt);
  status.innerHTML = `<span class="status-pill ${record.status === "revoked" ? "revoked" : "active"}">${record.status === "revoked" ? "Revoked" : "Active"}</span>`;
  copy.type = "button";
  copy.className = "table-action";
  copy.textContent = "Copy";
  copy.addEventListener("click", async () => {
    await navigator.clipboard.writeText(record.link);
    copy.textContent = "Copied";
    setTimeout(() => { copy.textContent = "Copy"; }, 1800);
  });
  open.href = record.link;
  open.target = "_blank";
  open.rel = "noopener noreferrer";
  open.className = "table-action link-action";
  open.textContent = "Open";
  actions.append(copy, open);

  if (record.status !== "revoked") {
    const change = document.createElement("button");
    const revoke = document.createElement("button");
    change.type = "button";
    change.className = "table-action";
    change.textContent = "Change";
    change.addEventListener("click", () => showPermissionEditor(record, row));
    revoke.type = "button";
    revoke.className = "table-action revoke-action";
    revoke.textContent = "Revoke";
    revoke.addEventListener("click", () => confirmAndRevoke(record));
    actions.append(change, revoke);
  } else {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "table-action revoke-action";
    remove.textContent = "Delete entry";
    remove.addEventListener("click", () => requestDeleteEntry(record));
    actions.append(remove);
  }
  row.append(file, note, access, created, status, actions);
  return row;
}

function showPermissionEditor(record, row) {
  const currentEditor = historyList.querySelector(".permission-editor-row");
  currentEditor?.remove();
  const editorRow = document.createElement("tr");
  const cell = document.createElement("td");
  const select = document.createElement("select");
  const save = document.createElement("button");
  const cancel = document.createElement("button");
  editorRow.className = "permission-editor-row";
  cell.colSpan = 6;
  Object.entries(SHARING_OPTIONS).forEach(([value, option]) => {
    const item = new Option(option.label, value);
    if (option.label === record.sharing) item.selected = true;
    select.add(item);
  });
  save.type = "button";
  save.className = "secondary-button";
  save.textContent = "Save access";
  save.addEventListener("click", () => ensureAuthorization(() => changePublicPermission(record, select.value)));
  cancel.type = "button";
  cancel.className = "text-button";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => editorRow.remove());
  cell.append("Change public access: ", select, save, cancel);
  editorRow.append(cell);
  row.after(editorRow);
}

function showNoteEditor(record) {
  recordBeingNoted = record;
  noteEditor.value = record.note || "";
  deleteNote.hidden = !record.note;
  noteDialog.showModal();
  noteEditor.focus();
}

function saveRecordNote() {
  if (!recordBeingNoted) return;
  const fileId = getFileId(recordBeingNoted);
  if (!fileId) {
    setMessage("This older history entry has no usable Drive file ID.", true);
    return;
  }
  updateHistoryRecord(fileId, { note: noteEditor.value.trim() });
  noteDialog.close();
  renderHistory();
  setMessage("Note saved to your sharing register.");
}

async function applyLinkPermission(fileId, role) {
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions?sendNotificationEmail=false`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ type: "anyone", role, allowFileDiscovery: false }),
  });
  return readResponse(response);
}

async function setDownloadRestriction(fileId, restricted = true) {
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,downloadRestrictions`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      downloadRestrictions: {
        itemDownloadRestriction: { restrictedForReaders: restricted, restrictedForWriters: false },
      },
    }),
  });
  return readResponse(response);
}

async function getPublicPermission(fileId) {
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions?fields=permissions(id,type,role,allowFileDiscovery)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const permissions = await readResponse(response);
  return permissions.permissions?.find((permission) => permission.type === "anyone");
}

async function changePublicPermission(record, mode) {
  const fileId = getFileId(record);
  if (!fileId) {
    setMessage("This older history entry has no usable Drive file ID.", true);
    return;
  }
  const sharing = SHARING_OPTIONS[mode];
  try {
    setMessage("Updating the Google Drive access setting…");
    const permission = await getPublicPermission(fileId);
    if (!permission) throw new Error("This link is already inactive in Google Drive.");
    if (sharing.restrictDownloads) await setDownloadRestriction(fileId, true);
    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions/${permission.id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ role: sharing.role, allowFileDiscovery: false }),
    });
    const updatedPermission = await readResponse(response);
    if (!sharing.restrictDownloads) await setDownloadRestriction(fileId, false);
    updateHistoryRecord(fileId, { sharing: sharing.label, anyonePermissionId: updatedPermission.id, status: "active" });
    renderHistory();
    setMessage("Access updated. The existing link stays the same.");
  } catch (error) {
    console.error(error);
    setMessage(`Access was not changed: ${error.message}`, true);
  }
}

function confirmAndRevoke(record) {
  const agreed = window.confirm(`Revoke public access to “${record.name}”? Anyone using this link will lose access, but the file will remain in your Google Drive.`);
  if (agreed) ensureAuthorization(() => revokePublicLink(record));
}

function requestDeleteEntry(record) {
  entryPendingDeletion = record;
  skipDeleteWarning.checked = false;
  if (localStorage.getItem(SKIP_DELETE_WARNING_KEY) === "true") {
    deletePendingEntry();
    return;
  }
  deleteEntryDialog.showModal();
}

function deletePendingEntry() {
  if (!entryPendingDeletion) return;
  deleteHistoryRecord(entryPendingDeletion);
  entryPendingDeletion = undefined;
  deleteEntryDialog.close();
  renderHistory();
  setMessage("The revoked share entry was removed from your register. The Google Drive file was not changed.");
}

async function revokePublicLink(record) {
  const fileId = getFileId(record);
  if (!fileId) {
    setMessage("This older history entry has no usable Drive file ID.", true);
    return;
  }
  try {
    setMessage("Removing public access from Google Drive…");
    const permission = await getPublicPermission(fileId);
    if (permission) {
      const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions/${permission.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) await readResponse(response);
    }
    updateHistoryRecord(fileId, { status: "revoked", revokedAt: new Date().toISOString() });
    renderHistory();
    setMessage("Public access revoked. The file is still safely in your Google Drive.");
  } catch (error) {
    console.error(error);
    setMessage(`Access was not revoked: ${error.message}`, true);
  }
}

function ensureAuthorization(task) {
  if (accessToken) {
    task();
    return;
  }
  afterAuthorization = task;
  tokenClient.requestAccessToken({ prompt: "consent" });
}

async function readResponse(response) {
  if (response.ok) return response.json();
  const payload = await response.json().catch(() => ({}));
  const error = new Error(payload.error?.message || `Google Drive returned ${response.status}`);
  error.status = response.status;
  throw error;
}

fileInput.addEventListener("change", (event) => chooseFile(event.target.files[0]));
["dragenter", "dragover"].forEach((eventName) => dropZone.addEventListener(eventName, (event) => {
  event.preventDefault();
  dropZone.classList.add("dragging");
}));
["dragleave", "drop"].forEach((eventName) => dropZone.addEventListener(eventName, (event) => {
  event.preventDefault();
  dropZone.classList.remove("dragging");
}));
dropZone.addEventListener("drop", (event) => chooseFile(event.dataTransfer.files[0]));

uploadButton.addEventListener("click", () => {
  if (readyForNextFile) {
    // Clearing the native input lets a user intentionally choose the same filename again.
    fileInput.value = "";
    fileInput.click();
    return;
  }
  if (!selectedFile) return;
  ensureAuthorization(uploadSelectedFile);
});

useExistingLink.addEventListener("click", async () => {
  if (!duplicateRecord) return;
  shareLink.value = duplicateRecord.link;
  openDriveLink.href = duplicateRecord.link;
  result.hidden = false;
  await navigator.clipboard.writeText(duplicateRecord.link);
  setMessage("Existing link copied. Nothing new was uploaded.");
});

uploadAnyway.addEventListener("click", () => {
  duplicateRecord = undefined;
  duplicateNotice.hidden = true;
  updateButton();
  uploadButton.click();
});

confirmDeleteEntry.addEventListener("click", () => {
  if (skipDeleteWarning.checked) localStorage.setItem(SKIP_DELETE_WARNING_KEY, "true");
  deletePendingEntry();
});

deleteEntryDialog.addEventListener("close", () => {
  entryPendingDeletion = undefined;
});

permissionSelect.addEventListener("change", () => {
  const sharing = SHARING_OPTIONS[permissionSelect.value];
  permissionDescription.textContent = sharing.description;
  editorWarning.hidden = permissionSelect.value !== "editor";
});

workspaceSelect.addEventListener("change", () => {
  if (workspaceSelect.value === "create-workspace") {
    showCreateWorkspaceDialog();
    return;
  }
  chosenUploadWorkspaceId = workspaceSelect.value;
});

createWorkspaceForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = workspaceName.value.trim();
  const workspaces = getWorkspaces();
  if (!name) return;
  if (workspaces.some((workspace) => workspace.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    workspaceFormError.textContent = "A workspace with that name already exists.";
    workspaceFormError.hidden = false;
    return;
  }
  const workspace = { id: `workspace-${crypto.randomUUID()}`, name };
  saveWorkspaces([...workspaces, workspace]);
  renderWorkspaces();
  chosenUploadWorkspaceId = workspace.id;
  workspaceSelect.value = chosenUploadWorkspaceId;
  selectedWorkspaceId = workspace.id;
  createWorkspaceDialog.close();
  renderHistory();
  setMessage(`Workspace “${name}” created. New uploads will now be saved there.`);
});

cancelCreateWorkspace.addEventListener("click", () => {
  createWorkspaceDialog.close();
  renderWorkspaces();
});

closeWorkspace.addEventListener("click", () => workspaceRegisterDialog.close());

noteForm.addEventListener("submit", (event) => {
  event.preventDefault();
  saveRecordNote();
});

cancelNote.addEventListener("click", () => noteDialog.close());

deleteNote.addEventListener("click", () => {
  noteEditor.value = "";
  saveRecordNote();
});

noteDialog.addEventListener("close", () => {
  recordBeingNoted = undefined;
});

syncButton.addEventListener("click", () => ensureAuthorization(syncRegister));

// Coming back to this tab picks up changes made on another device.
window.addEventListener("focus", () => {
  if (accessToken) syncRegister();
});

copyButton.addEventListener("click", async () => {
  await navigator.clipboard.writeText(shareLink.value);
  copyButton.textContent = "Copied";
  setTimeout(() => { copyButton.textContent = "Copy link"; }, 1800);
});

updateButton();
renderWorkspaces();
renderHistory();
loadGoogleConfiguration();
