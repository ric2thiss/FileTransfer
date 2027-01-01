const CLIENT_ID =
  "234100649226-bucbh8tni1ek6g7g3uk92im9rl0h3n9g.apps.googleusercontent.com";
const DRIVE_API = "https://www.googleapis.com";
function connect() {
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: DRIVE_API + "/auth/drive.file",
      include_granted_scopes: false,
      callback: (r) =>
        r.access_token
          ? resolve(r.access_token)
          : reject(Error("Access was not granted.")),
      error_callback: ({ type } = {}) => {
        const message =
          type === "popup_failed_to_open"
            ? "Your browser blocked Google sign-in. Allow pop-ups for this site and try again."
            : type === "popup_closed"
              ? "Google sign-in closed before it finished. Try again and keep the Google window open until you return to Relay."
              : "Google sign-in could not finish. Try again in Chrome or Safari.";
        reject(Error(message));
      },
    });
    client.requestAccessToken();
  });
}
async function copyFile(file, token, update) {
  const headers = {
    Authorization: "Bearer " + token,
    "Content-Type": "application/json",
  };
  const endpoint =
    DRIVE_API +
    (file.size
      ? "/upload/drive/v3/files?uploadType=resumable"
      : "/drive/v3/files");
  const start = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: file.name,
      mimeType: "application/octet-stream",
    }),
  });
  if (!start.ok) throw Error("Google could not create the file.");
  if (!file.size) return;
  const session = start.headers.get("Location");
  if (!session || new URL(session).origin !== DRIVE_API)
    throw Error("Drive upload session unavailable.");
  const chunk = 8 * 1024 * 1024;
  for (let offset = 0; offset < file.size; offset += chunk) {
    const end = Math.min(offset + chunk, file.size);
    const range = offset + "-" + (end - 1);
    const part = await fetch(file.url, {
      headers: { Range: "bytes=" + range },
    });
    if (part.status !== 206) throw Error("Transfer expired or unavailable.");
    const bytes = await part.blob();
    if (bytes.size !== end - offset) throw Error("Incomplete download.");
    const uploaded = await fetch(session, {
      method: "PUT",
      headers: {
        "Content-Range": "bytes " + range + "/" + file.size,
        "Content-Type": "application/octet-stream",
      },
      body: bytes,
    });
    if (end === file.size ? !uploaded.ok : uploaded.status !== 308)
      throw Error("Drive upload interrupted. Check available space.");
    update(Math.floor((end / file.size) * 100));
  }
}
let googleLoading;
function loadGoogle() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!googleLoading)
    googleLoading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const timer = setTimeout(fail, 15000);
      function fail() {
        clearTimeout(timer);
        script.remove();
        googleLoading = null;
        reject(
          Error(
            "Could not load Google sign-in. Check your connection or content blocker.",
          ),
        );
      }
      script.src = "https://accounts.google.com/gsi/client";
      script.onerror = fail;
      script.onload = () => {
        clearTimeout(timer);
        if (window.google?.accounts?.oauth2) resolve();
        else fail();
      };
      document.head.append(script);
    });
  return googleLoading;
}
function prepareDrive(button) {
  const warm = () => loadGoogle().catch(() => {});
  button.addEventListener("pointerenter", warm, { once: true });
  button.addEventListener("focus", warm, { once: true });
}
function showDriveError(message, items) {
  const output = document.querySelector("#error");
  output.textContent = message + " You can still download the files.";
  const code = new URL(items[0].url, location.origin).pathname.split("/")[3];
  const help = document.createElement("small");
  help.textContent =
    "Using an in-app browser? Copy this link and open it in Chrome or Safari.";
  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = "Copy transfer link";
  copy.onclick = async () => {
    const link = location.origin + "/?code=" + code;
    try {
      await navigator.clipboard.writeText(link);
      copy.textContent = "Link copied";
    } catch {
      const input = document.createElement("input");
      input.readOnly = true;
      input.value = link;
      copy.replaceWith(input);
      input.select();
    }
  };
  output.append(help, copy);
}
async function saveDrive(button, items) {
  const original = (button.dataset.label ??= button.textContent);
  document.querySelector("#error").replaceChildren();
  button.disabled = true;
  try {
    if (!window.google?.accounts?.oauth2) {
      button.textContent = "Loading Google�";
      await loadGoogle();
      button.textContent = "Continue with Google";
      button.disabled = false;
      return;
    }
    // Google's popup must be requested synchronously from a trusted gesture.
    button.textContent = "Waiting for Google�";
    const token = await connect();
    for (const [i, file] of items.entries()) {
      const update = (n) =>
        (button.textContent =
          "Saving " + (i + 1) + " of " + items.length + " · " + n + "%");
      update(0);
      await copyFile(file, token, update);
    }
    button.textContent = "Saved to Google Drive";
  } catch (e) {
    button.textContent = original;
    button.disabled = false;
    if (button.isConnected) showDriveError(e.message, items);
  }
}
