// TVs' own browsers have little memory and a slow chip. On those screens the game keeps its look
// but animates less and holds the music at a lower sample rate.

/** Samsung (Tizen), LG (webOS), and the other TV and streaming-stick browsers. */
const TV = /\bTV\b|SMART-TV|SmartTV|Tizen|Web0S|webOS|HbbTV|NetCast|BRAVIA|VIDAA|CrKey|Roku|\bAFT\w/i;

function decide(): boolean {
  // ?light=1 or ?light=0 on the TV page's address settles it, for trying either one.
  const asked = new URLSearchParams(location.search).get("light");
  if (asked !== null) return asked !== "0";
  const memory = (navigator as { deviceMemory?: number }).deviceMemory; // GB; missing in Safari
  return TV.test(navigator.userAgent) || (memory !== undefined && memory <= 2);
}

export const LIGHT = decide();
if (LIGHT) document.documentElement.classList.add("light");
