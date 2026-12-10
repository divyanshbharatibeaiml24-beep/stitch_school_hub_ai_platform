/* Shree Sharada — shared page loader + smooth page transitions.
   Loaded from <head> (not deferred) so the overlay is painted before the
   page content and before Tailwind finishes compiling. */
(function () {
  'use strict';

  var MIN_VISIBLE_MS = 700;
  var startedAt = (window.performance && performance.now) ? performance.now() : Date.now();

  function elapsed() {
    return ((window.performance && performance.now) ? performance.now() : Date.now()) - startedAt;
  }

  var loader = document.createElement('div');
  loader.id = 'sh-loader';
  loader.setAttribute('role', 'status');
  loader.setAttribute('aria-live', 'polite');
  loader.setAttribute('aria-label', 'Loading Shree Sharada');
  loader.innerHTML =
    '<div class="sh-loader__glow sh-loader__glow--one" aria-hidden="true"></div>' +
    '<div class="sh-loader__glow sh-loader__glow--two" aria-hidden="true"></div>' +
    '<div class="sh-loader__stage">' +
      '<div class="sh-loader__emblem">' +
        '<span class="sh-loader__ring sh-loader__ring--a" aria-hidden="true"></span>' +
        '<span class="sh-loader__ring sh-loader__ring--b" aria-hidden="true"></span>' +
        '<div class="sh-loader__core">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true">' +
            '<path d="M22 10 12 5 2 10l10 5 10-5Z"/>' +
            '<path d="M6 12.2V17c0 1.7 2.7 3 6 3s6-1.3 6-3v-4.8"/>' +
          '</svg>' +
        '</div>' +
      '</div>' +
      '<p class="sh-loader__brand">Shree <span>Sharada</span></p>' +
      '<p class="sh-loader__status">Initializing workspace' +
        '<span class="sh-loader__dots" aria-hidden="true"><i></i><i></i><i></i></span>' +
      '</p>' +
      '<div class="sh-loader__bar" aria-hidden="true"><span></span></div>' +
    '</div>';

  // Appending to <html> is safe before <body> exists; the overlay is fixed.
  (document.body || document.documentElement).appendChild(loader);

  var hidden = false;

  function hideLoader() {
    if (hidden) return;
    hidden = true;
    var remaining = Math.max(0, MIN_VISIBLE_MS - elapsed());
    setTimeout(function () {
      loader.classList.add('sh-loader--hidden');
      loader.setAttribute('aria-hidden', 'true');
      document.documentElement.classList.add('sh-ready');
    }, remaining);
  }

  if (document.readyState === 'complete') {
    hideLoader();
  } else {
    window.addEventListener('load', hideLoader);
  }

  // Safety net: never trap the user behind the overlay if a CDN stalls.
  setTimeout(hideLoader, 4500);

  // Restoring from the back/forward cache should not replay the loader.
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) {
      document.body.style.opacity = '';
      hideLoader();
    }
  });

  function isInternalDocumentLink(anchor) {
    if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return false;
    var href = anchor.getAttribute('href');
    if (!href || href.charAt(0) === '#' || href.indexOf('javascript:') === 0) return false;
    if (/^(https?:|mailto:|tel:|\/\/)/i.test(href)) return false;
    return /\.html?(\?|#|$)/i.test(href);
  }

  // Fade the loader back in when navigating between screens.
  document.addEventListener('click', function (event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    var anchor = event.target.closest ? event.target.closest('a[href]') : null;
    if (!isInternalDocumentLink(anchor)) return;

    var href = anchor.getAttribute('href');
    event.preventDefault();
    loader.classList.remove('sh-loader--hidden');
    loader.removeAttribute('aria-hidden');
    document.body.style.opacity = '0';
    setTimeout(function () {
      window.location.href = href;
    }, 260);
  });
})();
