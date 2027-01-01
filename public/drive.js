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
      error_callback: () => reject(Error("Google sign-in closed or blocked.")),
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
async function saveDrive(button, items) {
  const original = button.textContent;
  button.disabled = true;
  try {
    if (!window.google?.accounts?.oauth2) {
      button.textContent = "Loading Google…";
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.onload = resolve;
        script.onerror = () => reject(Error("Google sign-in unavailable."));
        document.head.append(script);
      });
      if (!navigator.userActivation.isActive) {
        button.textContent = "Continue with Google";
        button.disabled = false;
        return;
      }
    }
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
    document.querySelector("#error").textContent =
      e.message + " You can still download the files.";
  }
}
