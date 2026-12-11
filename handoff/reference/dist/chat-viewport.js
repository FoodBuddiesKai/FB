// Some mobile keyboards shrink only the visual viewport; others resize the layout.
(() => {
  const frame = document.querySelector('.app-frame');
  const viewport = window.visualViewport;
  if (!frame) return;
  const editors = '#minerQuestion,.chat-quick-compose textarea,.chat-controls textarea,.chat-controls input:not([type]),.chat-controls input[type="text"],' +
    '#communityContent textarea,#communityContent input:not([type]),#communityContent input[type="text"],#communityContent input[type="number"],#profileSettings input[type="text"],#profileSettings textarea';
  let composer = null;
  let pending = false;

  function update() {
    pending = false;
    const active = document.activeElement;
    const focused = active?.matches(editors);
    if (focused) composer = active.closest('form');
    const height = viewport?.height || window.innerHeight;
    const obscured = window.innerHeight - height > 80;
    // Keep the compose row still while a tap moves focus from its field to Send.
    if (!focused && (!obscured || !composer?.getClientRects().length)) composer = null;
    const zoomed = viewport && Math.abs(viewport.scale - 1) > .01;
    const editing = Boolean(composer && !zoomed);
    const adjusted = editing && obscured;
    frame.toggleAttribute('data-chat-compact', editing && height < 510);
    frame.toggleAttribute('data-chat-short', editing && height < 380);
    frame.toggleAttribute('data-chat-raised', adjusted);
    if (adjusted) {
      frame.style.setProperty('--chat-visible-top', Math.max(0, viewport.offsetTop) + 'px');
      frame.style.setProperty('--chat-visible-height', height + 'px');
    } else {
      frame.style.removeProperty('--chat-visible-top');
      frame.style.removeProperty('--chat-visible-height');
    }
  }

  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(update);
  }
  document.addEventListener('focusin', schedule);
  document.addEventListener('focusout', schedule);
  viewport?.addEventListener('resize', schedule);
  viewport?.addEventListener('scroll', schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);
  window.addEventListener('pageshow', schedule);
})();
