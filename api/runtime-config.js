module.exports = (request, response) => {
  const googleClientId = process.env.GOOGLE_OAUTH_CLIENT_ID;

  if (!googleClientId) {
    response.status(503).json({ error: "Google Drive is not configured yet." });
    return;
  }

  // OAuth client IDs identify a browser application and are intentionally usable by the browser.
  // A client secret must never be returned from this endpoint.
  response.setHeader("Cache-Control", "no-store");
  response.status(200).json({ googleClientId });
};
