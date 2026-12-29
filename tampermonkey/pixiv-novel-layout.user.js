// ==UserScript==
// @name         Pixiv 小说阅读布局
// @namespace    https://github.com/CMander02/tools
// @version      1.0.0
// @description  将 Pixiv 小说正文居中，并把侧栏靠右排列。
// @match        https://www.pixiv.net/*
// @run-at       document-start
// @grant        GM_addStyle
// @grant        window.onurlchange
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  // The desktop reading column contains a second <main> for the novel text.
  const row = 'div:has(> main:first-child main):has(> main:first-child + aside:last-child)';
  const page = 'div:has(> div > main:first-child + aside:last-child)';

  const style = GM_addStyle(`
    body:has(main:first-child + aside:last-child):has(main main) {
      min-width: 0 !important;
    }

    div:has(> div > div > main:first-child main):has(> div > div > main:first-child + aside:last-child) {
      container: pixiv-novel / inline-size;
    }

    @container pixiv-novel (width < 1160px) {
      ${page} {
        box-sizing: border-box;
        max-width: 100%;
        padding-inline: min(72px, 5cqw);
      }

      ${page} > aside {
        overflow-x: auto;
      }
    }

    /* Keep Pixiv's fixed-width banner and footer scrollable on narrow windows. */
    @media (width < 1200px) {
      body:has(main:first-child + aside:last-child):has(main main)
        :is(.bg-background1, .__top_side_menu_body > .bg-background2) {
        overflow-x: auto;
      }
    }

    ${row} {
      --reading-width: 912px;
      --sidebar-width: 288px;
      --layout-width: min(var(--reading-width), calc(100cqw - 32px));
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      align-items: start;
      gap: 24px;
      width: var(--layout-width);
      margin-inline: calc((100% - var(--layout-width)) / 2);
    }

    ${row} > main,
    ${row} main main {
      width: 100%;
      min-width: 0;
    }

    ${row} main main {
      container-type: inline-size;
    }

    /* Pixiv sizes full-width illustrations using its original column width. */
    ${row} main main figure[writing-mode="horizontal-tb"] {
      max-width: 100cqw;
      margin-inline: 0;
      left: 50%;
      translate: -50% 0;
    }

    ${row} main main figure[writing-mode="horizontal-tb"] :is(div, img) {
      max-width: 100%;
      height: auto;
    }

    ${row} > aside {
      width: min(var(--sidebar-width), 100%);
      min-width: 0;
      margin-inline: 0;
      justify-self: end;
    }

    /* Leave at least 640px in the middle, plus two 288px sides, two 24px
       gaps, and two 24px outer gutters. */
    @container pixiv-novel (min-width: 1312px) {
      ${row} {
        --layout-width: calc(100cqw - 48px);
        grid-template-columns: minmax(var(--sidebar-width), 1fr)
                               minmax(0, var(--reading-width))
                               minmax(var(--sidebar-width), 1fr);
      }

      ${row} > main { grid-column: 2; }
      ${row} > aside { grid-column: 3; }
    }
  `);

  // Pixiv can open a novel from a series page without reloading the document.
  function updateStyle() {
    style.media = location.pathname === '/novel/show.php' ? 'all' : 'not all';
  }

  updateStyle();
  window.addEventListener('urlchange', updateStyle);
})();
