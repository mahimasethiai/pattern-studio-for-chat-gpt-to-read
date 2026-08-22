/* Stop `npm install` from downloading a browser.
 *
 * puppeteer is only used by test/browser.test.mjs, which nothing in a deploy
 * runs — but its install script fetches Chrome and chrome-headless-shell
 * regardless, which measured at 651MB and 23s on every build. Moving the
 * dependency to optionalDependencies does NOT prevent that: npm installs
 * optional dependencies by default, and the download happens either way
 * (verified — the browser cache filled up identically from both sections).
 * Nor does an .npmrc entry: npm rejects `puppeteer_skip_download` as unknown
 * project config and downloads anyway. This file is what actually works,
 * taking a clean install from 23s and 651MB to 2s and nothing.
 *
 * .cjs on purpose — the package is "type": "module" and puppeteer reads this
 * as CommonJS.
 *
 * To run the browser test, fetch a browser once:
 *     npm run test:browser:setup
 * It lands in the default cache directory, which is where puppeteer.launch()
 * looks, so nothing else needs configuring.
 */
module.exports = { skipDownload: true };
