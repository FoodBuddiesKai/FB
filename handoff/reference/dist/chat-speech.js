// A hold creates one browser recognition session. Text is committed only after a clean end.
(() => {
  'use strict';
  function engine() {
    return window.isSecureContext === false ? null : window.SpeechRecognition || window.webkitSpeechRecognition;
  }
  function bind(hold, callbacks) {
    let active = null;
    let pointer = null;
    let key = null;
    function close(session) {
      if (active !== session) return false;
      window.clearTimeout(session.watchdog);
      active = null; pointer = null; key = null;
      callbacks.listening(false);
      return true;
    }
    function cancel() {
      const session = active;
      if (session && close(session)) {
        try { session.recognition.abort(); } catch {}
      }
    }
    function fail(session) {
      if (close(session)) {
        try { session.recognition.abort(); } catch {}
        callbacks.fallback();
      }
    }
    function stop(session) {
      if (session.stopping) return;
      session.stopping = true;
      window.clearTimeout(session.watchdog);
      try { session.recognition.stop(); }
      catch { fail(session); return; }
      // Each result may arrive after release. Never let a stalled engine lock the composer.
      if (active === session) session.watchdog = window.setTimeout(() => fail(session), 8000);
    }
    function start() {
      if (active || !callbacks.enabled()) return;
      const Engine = engine();
      if (!Engine) { callbacks.fallback(); return; }
      let recognition;
      try { recognition = new Engine(); } catch { callbacks.fallback(); return; }
      const session = {recognition, began:false, released:false, stopping:false, text:''};
      active = session;
      recognition.lang = document.documentElement.lang === 'en' ? 'en-US' : 'zh-CN';
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.onstart = () => {
        if (active !== session) return;
        session.began = true;
        if (session.released) stop(session);
      };
      recognition.onresult = event => {
        if (active !== session) return;
        // Result lists are cumulative; a repeated result must not duplicate the user's words.
        session.text = Array.from(event.results)
          .filter(result => result.isFinal)
          .map(result => result[0]?.transcript || '').join('').trim();
      };
      recognition.onerror = event => {
        if (event.error === 'aborted') { close(session); return; }
        fail(session);
      };
      recognition.onend = () => {
        if (!close(session)) return;
        if (session.text) callbacks.commit(session.text);
        else callbacks.fallback();
      };
      callbacks.listening(true);
      try { recognition.start(); } catch { fail(session); }
    }
    function release() {
      if (!active) return;
      active.released = true;
      if (active.began) stop(active);
      else {
        const session = active;
        session.watchdog = window.setTimeout(() => fail(session), 12000);
      }
    }
    hold.addEventListener('pointerdown', event => {
      if (event.button !== 0 || pointer !== null || !event.isPrimary) return;
      event.preventDefault();
      pointer = event.pointerId;
      try { hold.setPointerCapture(pointer); } catch {}
      start();
    });
    hold.addEventListener('pointerup', event => {
      if (event.pointerId !== pointer) return;
      pointer = null;
      const bounds = hold.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) cancel();
      else release();
    });
    function interrupt(event) {
      if (event.pointerId !== pointer) return;
      pointer = null; cancel();
    }
    hold.addEventListener('pointercancel', interrupt);
    hold.addEventListener('lostpointercapture', interrupt);
    hold.addEventListener('keydown', event => {
      if (event.key === 'Escape') { cancel(); key = null; return; }
      if (event.key !== ' ' && event.key !== 'Enter') return;
      event.preventDefault();
      if (!event.repeat && !key) { key = event.key; start(); }
    });
    hold.addEventListener('keyup', event => {
      if (event.key !== key) return;
      event.preventDefault(); key = null; release();
    });
    hold.addEventListener('click', event => {
      // Assistive technology can activate buttons without any preceding key/pointer event.
      if (event.detail === 0 && !key) { if (active) release(); else start(); }
    });
    const onHide = () => { if (document.hidden) cancel(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', cancel);
    return {
      cancel,
      busy: () => Boolean(active),
      dispose() {
        cancel();
        document.removeEventListener('visibilitychange', onHide);
        window.removeEventListener('pagehide', cancel);
      }
    };
  }
  window.FoodBudiesSpeech = {supported: () => Boolean(engine()), bind};
})();
