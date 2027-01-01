# Relay
Run npm ci and npm start with Node 22 and open http://localhost:3000. Use the LAN address when testing QR codes on another device. Run npm test with Chrome installed and the server running. BASE can point to another running instance.

The local Express app stores uploads under storage/ and purges expired transfers every minute. The hosted worker uses a private R2 binding named BUCKET. Run node build-hosted.js with a registered hosted/.openai/hosting.json to generate the self-contained Worker. Deploy hosted/index.js as an ES module. File access expires after 24 hours. Hosted cleanup runs on subsequent uploads or expired requests, so physical deletion can be delayed.

Anyone holding a code, link or QR can retrieve the files. No end-to-end encryption. Avoid sensitive content. Save to Drive uses native file sharing where supported and otherwise provides a manual download and Google Drive upload flow.
