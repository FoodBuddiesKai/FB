// Browser-context probe, usable with page.evaluate or an instrumented WebKit page.
module.exports = async function checkChatKeyboard({tab, mode}) {
  const q = selector => document.querySelector(selector);
  const frame = q('.app-frame');
  const viewport = window.visualViewport;
  const inputSelector = tab === 'community' ? '.chat-quick-input' : '.chat-controls textarea';
  const sendSelector = tab === 'community' ? '.chat-quick-send' : '.chat-send';
  const pause = () => new Promise(done => setTimeout(done, 65));
  const assert = (condition, reason) => { if (!condition) throw Error(tab+' '+mode+': '+reason); };
  q('[data-nav="'+tab+'"]').click();
  for (let attempt=0; attempt<45 && !q(inputSelector)?.getClientRects().length; attempt++) await pause();
  const input = q(inputSelector);
  assert(input?.getClientRects().length, 'composer did not open');
  const originalValue = input.value;
  const baseline = frame.getBoundingClientRect().height;
  input.focus();
  function type(value) {
    input.value = value;
    input.dispatchEvent(new Event('input', {bubbles:true}));
  }
  type('拼餐');
  const geometry = [];
  function visible(label, top, height) {
    const bounds = {label};
    for (const [name, node] of [['miner',q('#traveler')],['input',input],['send',q(sendSelector)]]) {
      const b = node.getBoundingClientRect();
      bounds[name] = [b.top,b.bottom];
      assert(b.width>0 && b.height>0 && b.top>=top-1 && b.bottom<=top+height+1,
        label+' '+name+' '+JSON.stringify(bounds[name])+' outside '+JSON.stringify([top,top+height]));
      if (name !== 'miner') {
        const hit = document.elementFromPoint((b.left+b.right)/2,(b.top+b.bottom)/2);
        assert(node.contains(hit), label+' '+name+' is obscured');
      }
    }
    geometry.push(bounds);
  }
  await pause();
  try {
    if (mode === 'layout') {
      visible('resized layout', 0, window.innerHeight);
      return geometry;
    }
    let simulatedHeight = viewport.height, offset = 0, scale = 1;
    const descriptors = Object.fromEntries(['height','offsetTop','scale'].map(key => [key,Object.getOwnPropertyDescriptor(viewport,key)]));
    const signal = async () => {
      viewport.dispatchEvent(new Event('resize'));
      viewport.dispatchEvent(new Event('scroll'));
      await pause();
    };
    try {
      Object.defineProperties(viewport,{
        height:{get:()=>simulatedHeight,configurable:true},
        offsetTop:{get:()=>offset,configurable:true},
        scale:{get:()=>scale,configurable:true}
      });
      simulatedHeight=335;
      await signal();
      visible('keyboard',offset,simulatedHeight);
      offset=44;
      await signal();
      visible('keyboard pan',offset,simulatedHeight);
      scale=1.4;
      await signal();
      assert(!frame.hasAttribute('data-chat-raised') && !frame.hasAttribute('data-chat-compact'),
        'app overrides pinch zoom');
      scale=1;
      await signal();
      visible('keyboard after zoom',offset,simulatedHeight);
      offset=0; simulatedHeight=baseline;
      await signal();
      visible('keyboard dismissed',offset,baseline);
      assert(Math.abs(frame.getBoundingClientRect().height-baseline)<1,'height did not recover');
    } finally {
      for (const [key, descriptor] of Object.entries(descriptors)) {
        if (descriptor) Object.defineProperty(viewport,key,descriptor); else delete viewport[key];
      }
      await signal();
    }
    return geometry;
  } finally {
    type(originalValue);
    input.blur();
    await pause();
  }
};
