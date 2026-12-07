// Asks Vercel to rebuild the public website after content changes in the admin panel, so the
// pre-built pages (what Google and link previews read first) carry the new wording.
// SITE_REBUILD_HOOK = the frontend project's Deploy Hook URL
// (Vercel > frontend project > Settings > Git > Deploy Hooks). Unset: nothing happens, and the
// change still shows to visitors straight away; the pre-built pages update at the next deploy.
const requestRebuild = async () => {
  const url = process.env.SITE_REBUILD_HOOK;
  if (!url || !/^https:\/\/api\.vercel\.com\//.test(url)) return false;
  try {
    const res = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(4000) });
    return res.ok;
  } catch {
    return false;
  }
};

module.exports = { requestRebuild };
