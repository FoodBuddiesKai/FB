#!/usr/bin/env python3
"""Build the portable, simulator-only FoodBudies phone preview from reference/dist."""
import argparse
import base64
import html
import json
import mimetypes
from pathlib import Path
import re

HOSTED_TEST = 'https://foodbuddies-campus-pool-demo.browndrift16.chatgpt.site/'
CSS_URL = re.compile(r'url\(\s*[\'"]?(assets/[^)\'"\s]+)[\'"]?\s*\)')
STYLES = re.compile(r'<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>')
SCRIPTS = re.compile(r'<script\b[^>]*src="([^"]+)"[^>]*>\s*</script>')
SRC = re.compile(r'\b(src|poster)="(assets/[^"#]+)"')

SRC_JS_ASSET = re.compile(r'"(assets/[^"\s]+\.(?:webp|png|jpe?g))"')

# Some file viewers isolate local origins. Use ephemeral data only if persistence
# is unavailable; all compiled references below stay inside this demo's stores.
BOOT = r'''
(async function startStandalone() {
  const config = window.FoodBuddiesStandalone;
  // A framed phone cannot see an on-screen keyboard that covers its tablet host.
  // Report only whether an editor is focused. Its contents stay in the app.
  if (location.protocol === 'about:' && window.parent !== window) {
    const notifyChatFocus = () => {
      const field = document.activeElement;
      const editor = field?.closest('.chat-quick-compose,.chat-controls,#minerChat,#communityContent,#profileSettings');
      const active = editor && field.matches('textarea,input:not([type]),input[type="text"],input[type="number"]') &&
        !field.readOnly && !field.disabled;
      window.parent.postMessage({kind:'foodbudies-preview-chat-focus',active:!!active},'*');
    };
    document.addEventListener('focusin',notifyChatFocus);
    document.addEventListener('focusout',() => setTimeout(notifyChatFocus,0));
  }
  config.onNavigate = (hash,mode) => {
    if (location.protocol === 'about:' && window.parent !== window) {
      window.parent.postMessage({kind:'foodbudies-preview-route',hash,mode},'*');
      return true;
    }
    return false;
  };
  const marker = document.getElementById('previewPermissionNote');
  const prefix = 'foodbudies.app-preview.v1.';
  function browserStore(name) { try { return window[name]; } catch { return null; } }
  function canPersist(db) {
    if (!db) return Promise.resolve(false);
    return new Promise(resolve => {
      let expired = false;
      const timer = setTimeout(() => { expired = true; resolve(false); }, 1800);
      function finish(ok) { clearTimeout(timer); if (!expired) resolve(ok); }
      let req;
      try { req = db.open('foodbudies-phone-preview-check',1); } catch { finish(false); return; }
      req.onupgradeneeded = () => { req.result.createObjectStore('probe'); };
      req.onerror = req.onblocked = () => finish(false);
      req.onsuccess = () => {
        const handle = req.result;
        if (expired) { handle.close(); return; }
        try {
          const tx = handle.transaction('probe','readwrite');
          tx.objectStore('probe').put('ok','check');
          tx.oncomplete = () => { handle.close(); finish(true); };
          tx.onerror = tx.onabort = () => { handle.close(); finish(false); };
        } catch { handle.close(); finish(false); }
      };
    });
  }
  const db = browserStore('indexedDB');
  const dbAvailable = await canPersist(db);
  let durable = browserStore('localStorage');
  try { durable.setItem(prefix + 'check', 'ok'); durable.removeItem(prefix + 'check'); } catch { durable = null; }
  let locks;
  try { locks = navigator.locks; if (locks) await locks.request(prefix + 'probe', async () => {}); } catch { locks = null; }
  const locker = locks || (dbAvailable ? null : false);
  const persistentOrders = !!durable && locker !== false;
  const memory = new Map();
  function ownKeys() {
    return Object.keys(durable).filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length));
  }
  config.storage = persistentOrders ? {
    getItem: key => durable.getItem(prefix+key), setItem: (key,val) => durable.setItem(prefix+key,val),
    removeItem: key => durable.removeItem(prefix+key), get length() {return ownKeys().length;}, key: i => ownKeys()[i] ?? null
  } : {
    getItem: key => memory.get(key) ?? null, setItem: (key,val) => memory.set(key,String(val)),
    removeItem: key => memory.delete(key), get length() {return memory.size;}, key: i => [...memory.keys()][i] ?? null
  };
  config.walletKeyPrefix = prefix;
  config.volatileOrders = !persistentOrders;
  config.locks = locks;
  config.uuid = () => {
    const cryptoApi = browserStore('crypto');
    if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
    const bytes = new Uint8Array(16);
    if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes);
    else for (let i=0;i<16;i++) bytes[i]=Math.floor(Math.random()*256);
    bytes[6]=(bytes[6]&15)|64; bytes[8]=(bytes[8]&63)|128;
    const encoded = Array.from(bytes,b => b.toString(16).padStart(2,'0')).join('');
    return [encoded.slice(0,8),encoded.slice(8,12),encoded.slice(12,16),encoded.slice(16,20),encoded.slice(20)].join('-');
  };
  config.volatileCommunity = !dbAvailable;
  if (!dbAvailable) {
    // Transient backing for the same scoped demo feed, attachment, and comment
    // records. The community module still owns seeds, limits, and validation.
    const records = {posts:new Map(), media:new Map(), comments:new Map()};
    config.transact = async (names, mode, start) => {
      const staged = Object.fromEntries(names.map(name => [name,new Map(records[name])]));
      const pending = [];
      // IndexedDB returns value copies. Nested market items must not share references
      // with previously returned metadata or aborted staging writes. Blobs are immutable.
      const copy = value => {
        if (value == null || typeof value !== 'object' || value instanceof Blob) return value;
        if (Object.prototype.toString.call(value) === '[object ArrayBuffer]') return value.slice(0);
        if (Array.isArray(value)) return value.map(copy);
        return Object.fromEntries(Object.entries(value).map(([key,item]) => [key,copy(item)]));
      };
      const read = result => { const request = {result}; pending.push(request); return request; };
      const database = {objectStore(name) {
        const rows = staged[name];
        return {
          get: key => read(copy(rows.get(key))),
          getAll: () => read([...rows.values()].map(copy)),
          put: (value, key = value.id) => rows.set(key,copy(value)),
          add(value,key = value.id) { if(rows.has(key)) throw Error('记录已存在'); rows.set(key,copy(value)); },
          index: key => ({getAll(value) {
            const field = ({byScope:'scope',byPost:'postId'})[key];
            if (!field) throw Error('未知的社区分类');
            return read([...rows.values()].filter(row=>row[field]===value).map(copy));
          }})
        };
      }};
      let result;
      start(database, value => result=value, error => { throw error; });
      for (const request of pending) request.onsuccess?.();
      if(mode==='readwrite') for (const name of names) records[name]=staged[name];
      return result;
    };
  }
  if (!persistentOrders || !dbAvailable) {
    marker.hidden = false;
    marker.textContent = !persistentOrders && !dbAvailable ? '本次演示数据关闭后清除' : !dbAvailable ? '社区试用数据关闭后清除' : '拼单试用数据关闭后清除';
  }
  for (const block of document.querySelectorAll('script[type="application/x-foodbudies-source"]')) {
    const script = document.createElement('script'); script.textContent = block.textContent;
    document.body.append(script); block.remove();
  }
})().catch(() => {
  const note = document.getElementById('previewPermissionNote');
  note.hidden = false; note.textContent = '当前查看器无法运行完整演示，请下载后在浏览器中打开，或从本机 HTTP 服务打开。';
});
'''

CHROME = r'''
:root{color-scheme:light}*{box-sizing:border-box}html,body{margin:0;min-height:100%;font-family:system-ui,sans-serif}
body{display:grid;min-height:100vh;min-height:100dvh;place-items:center;background:#e5ddce;background-image:radial-gradient(ellipse at 50% 40%,#fcf8ee 8%,#e7dfd1 67%,#d9cebd 100%)}
.phone{width:calc(390px + 14px);max-width:100vw;height:min(872px,100vh);height:min(872px,100dvh);min-height:260px;display:grid;grid-template-rows:minmax(0,1fr);border:7px solid #332b23;border-radius:40px;background:#fcf7ea;overflow:hidden;box-shadow:0 16px 50px #31251c35,0 0 0 1px #615347,0 2px 6px #3025182b}
.phone[data-keyboard]{position:absolute;top:var(--phone-visible-top);left:var(--phone-visible-center);height:var(--phone-visible-height);min-height:0;transform:translateX(-50%);}
.phone iframe{display:block;border:0;width:100%;height:100%;min-height:0;background:#faf4e6}
@media(min-height:720px){.phone{height:min(872px,calc(100dvh - 32px))}}
.load-note{max-width:30em;margin:1rem;font-size:15px;line-height:1.6;color:#392e24}
'''

def data_uri(file):
    mime = mimetypes.guess_type(file.name)[0]
    if not mime:
        raise ValueError('Unexpected asset type: ' + file.name)
    return 'data:' + mime + ';base64,' + base64.b64encode(file.read_bytes()).decode('ascii')


def externalize_link(fragment, relative, absolute):
    return fragment.replace('href="' + relative + '"', 'target="_blank" rel="noopener noreferrer" href="' + absolute + '"')


def bundle(dist):
    entry = (dist/'index.html').read_text()
    # Keep the portable app in sync with the native entry point. All required
    # behavior/styles for the third tab are local and retain their declared order.
    if 'id="myMeals"' in entry:
        styles = {m[1] for m in STYLES.finditer(entry)}
        modules = {m[1] for m in SCRIPTS.finditer(entry)}
        for module in ('reminder-hall', 'locale', 'bao-profile'):
            if module+'.js' not in modules or module+'.css' not in styles:
                raise ValueError('My Meals requires both local resources for '+module)

    cache = {}
    def uri(name):
        if name not in cache:
            cache[name] = data_uri(dist/name)
        return cache[name]
    def style(match):
        css = (dist/match[1]).read_text()
        return '<style>' + CSS_URL.sub(lambda m: 'url("' + uri(m[1]) + '")',css) + '</style>'
    entry = STYLES.sub(style, entry)
    scripts = []
    def script(match):
        path = match[1]
        source = (dist/path).read_text()
        if path == 'catalog.js':
            image_expr = 'id === "meal" ? "assets/meal.webp" : "assets/menu/" + id + ".webp"'
            if source.count(image_expr) != 1:
                raise ValueError('Review current catalog image mapping')
            mapping = {'meal': uri('assets/meal.webp')}
            mapping.update({file.stem:uri('assets/menu/'+file.name) for file in sorted((dist/'assets/menu').glob('*.webp'))})
            # Construct the mapping once, outside the product mapper.
            source = source.replace('const products =', 'const previewPhotos = '+json.dumps(mapping,separators=(',',':'))+';\n  const products =',1)
            source = source.replace(image_expr,'previewPhotos[id]')
        if path == 'share-module.js':
            source = source.replace('"assets/share-icons.svg#" + id','"#" + id')
        if path in ('app.js', 'demo-wallet.js'):
            source = re.sub(r'(?<![\w.])localStorage\b','window.FoodBuddiesStandalone.storage',source)
            source = source.replace('root.localStorage','window.FoodBuddiesStandalone.storage')
        if path == 'demo-wallet.js':
            source = source.replace('function exclusively(work) {','function exclusively(work) {\n    if(window.FoodBuddiesStandalone.volatileOrders) return Promise.resolve().then(work);')
            source = source.replace('root.navigator?.locks','window.FoodBuddiesStandalone.locks').replace('root.navigator.locks.request','window.FoodBuddiesStandalone.locks.request')
        if path == 'app.js':
            source = source.replace('event.key!==FoodBuddiesDemoWallet.key', 'event.key!==window.FoodBuddiesStandalone.walletKeyPrefix+FoodBuddiesDemoWallet.key')
            # Node/QA demos remain date-pinned when one is supplied. The portable
            # document runs in local simulator mode even if a caller passed demo=0.
            source = re.sub(r'(const params = new URLSearchParams\([^;]+;)', r'\1\nparams.set("demo","1");',source,count=1)
        if path in ('app.js','community-store.js','reminder-hall.js'):
            source=re.sub(r'(?<![\w.])(?:root\.)?crypto\.randomUUID\(\)','window.FoodBuddiesStandalone.uuid()',source)
        if path in ('community-store.js','reminder-hall.js','bao-profile.js'):
            # Sample attachments used by the market or chat must be viewable offline.
            source = SRC_JS_ASSET.sub(lambda m: '"'+uri(m[1])+'"',source)
        if path == 'community-store.js':
            entrypoint = 'async function transact(names, mode, start) {'
            if source.count(entrypoint) != 1: raise ValueError('Review the community transaction adapter')
            source = source.replace(entrypoint, entrypoint + '\n    if (window.FoodBuddiesStandalone.volatileCommunity) return window.FoodBuddiesStandalone.transact(names,mode,start);')
            source = source.replace('label: \"本机试用\"','label: window.FoodBuddiesStandalone.volatileCommunity ? \"本次试用 · 关闭后清除\" : \"本机试用\"')
            source=source.replace('"foodbudies-community-demo-v1"','"foodbudies-phone-preview-community-v1"')
        source = re.sub(r'</script',r'<\\/script',source,flags=re.I)
        scripts.append('<script type="application/x-foodbudies-source" data-name="'+html.escape(path)+'">'+source+'</script>')
        return ''
    entry = SCRIPTS.sub(script,entry)
    entry=SRC.sub(lambda m:m[1]+'="'+uri(m[2])+'"',entry)
    icons=(dist/'assets/share-icons.svg').read_text().replace('<svg ', '<svg aria-hidden="true" width="0" height="0" style="position:absolute;pointer-events:none" ',1)
    entry = externalize_link(entry,'handoff.html', HOSTED_TEST+'handoff.html')
    entry=entry.replace('href="./" class="brand"','href="#home" class="brand"')
    marker='<p id="previewPermissionNote" hidden role="status" style="margin:8px 16px;font:13px/1.4 system-ui;color:#6b5143"></p>'
    config='<script>window.FoodBuddiesStandalone={shareBase:'+json.dumps(HOSTED_TEST)+',search:__STANDALONE_SEARCH__,hash:__STANDALONE_HASH__};</script>'
    scripts.extend(['<script>'+BOOT+'</script>'])
    if '</footer>' not in entry: raise ValueError('Preview notice requires a footer')
    entry=entry.replace('</footer>', '</footer>'+marker, 1)
    return entry.replace('</body>',icons+config+''.join(scripts)+'</body>')


def outer(page):
    payload=base64.b64encode(page.encode('utf8')).decode('ascii')
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#f9f3e5"><title>饭搭子 · App 交互原型</title><style>'+CHROME+'''</style></head><body>
<p class="load-note" id="launchNote">正在打开交互原型… 若当前查看器仅支持预览，请下载后用浏览器打开。</p><noscript><p class="load-note">启用 JavaScript 即可体验交互。</p></noscript>
<script type="application/octet-stream" id="appSource">'''+payload+'''</script>
<script>
(() => {
  function literal(value) { return JSON.stringify(value).replace(/</g,'\\\\u003c'); }
  const bytes=Uint8Array.from(atob(document.getElementById('appSource').textContent),letter=>letter.charCodeAt(0));
  const app=new TextDecoder().decode(bytes).replace(/__STANDALONE_(SEARCH|HASH)__/g,(_,key)=>literal(key==='SEARCH'?location.search:location.hash));
  if(matchMedia('(max-width:540px)').matches) {
    // On WebKit a parser-executed document.open may leave the launch page as
    // a sibling of the app. Replace it after the outer parser has finished.
    const openPhone = () => { document.open(); document.write(app); document.close(); };
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', () => setTimeout(openPhone,0), {once:true});
    } else openPhone();
    return;
  }
  const shell=document.createElement('main'); shell.className='phone';
  const frame=document.createElement('iframe'); frame.title='饭搭子 App 交互原型'; frame.allow='clipboard-write; web-share; microphone';
  // The host and the framed phone share one bookmarkable route. file:// has
  // an opaque origin in some browsers, so validate the sending window and route.
  let chatFocus=false, frameRequest=0;
  const viewport=window.visualViewport;
  function adjustPhone() {
    frameRequest=0;
    if (!viewport || !chatFocus || Math.abs(viewport.scale-1)>.025 ||
        document.documentElement.clientHeight-viewport.height<=80) {
      shell.removeAttribute('data-keyboard');
      return;
    }
    const height=Math.max(1,Math.min(872,viewport.height-12));
    const top=window.scrollY+viewport.offsetTop+(viewport.height-height)/2;
    const center=window.scrollX+viewport.offsetLeft+viewport.width/2;
    shell.style.setProperty('--phone-visible-height',height+'px');
    shell.style.setProperty('--phone-visible-top',top+'px');
    shell.style.setProperty('--phone-visible-center',center+'px');
    shell.toggleAttribute('data-keyboard',true);
  }
  function schedulePhone() {
    if (!frameRequest) frameRequest=window.requestAnimationFrame(adjustPhone);
  }
  if (viewport) {
    viewport.addEventListener('resize',schedulePhone);
    viewport.addEventListener('scroll',schedulePhone);
    window.addEventListener('resize',schedulePhone);
    window.addEventListener('orientationchange',schedulePhone);
  }
  window.addEventListener('message', event => {
    if (event.source !== frame.contentWindow) return;
    if (event.data?.kind==='foodbudies-preview-chat-focus') {
      chatFocus=event.data.active===true; if(viewport)schedulePhone(); return;
    }
    if (event.data?.kind!=='foodbudies-preview-route' || !['#home','#community','#meals','#order','#settings'].includes(event.data.hash)) return;
    chatFocus=false;if(viewport)schedulePhone();
    if(location.hash===event.data.hash)return;
    try {
      if(event.data.mode==='push')history.pushState(null,'',event.data.hash);
      else history.replaceState(null,'',event.data.hash);
    } catch {}
  });
  function restorePhoneRoute(){frame.contentWindow?.postMessage({kind:'foodbudies-preview-history',hash:location.hash},'*');}
  window.addEventListener('popstate',restorePhoneRoute);
  window.addEventListener('hashchange',restorePhoneRoute);
  document.getElementById('launchNote').remove(); shell.append(frame); document.body.append(shell); frame.srcdoc=app;
})();
</script></body></html>'''

if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',type=Path,default=Path(__file__).resolve().parents[1]/'dist',help='reference/dist directory')
    parser.add_argument('--out',required=True,type=Path,help='output .html file')
    args=parser.parse_args()
    if not args.source.is_dir(): parser.error('pass --source path/to/reference/dist')
    result=outer(bundle(args.source))
    args.out.parent.mkdir(parents=True,exist_ok=True)
    args.out.write_text(result,encoding='utf-8')
    print(f'{args.out.name}  {args.out.stat().st_size:,} bytes')
