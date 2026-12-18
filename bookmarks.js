(function(root) {
  "use strict";
  const FLASH_MS = 800;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const valid = a => a && Number.isInteger(a.page) && a.page >= 0 &&
    [a.x,a.y,a.u,a.v].every(Number.isFinite);
  const round = n => Math.round(n * 10000) / 10000;

  // A single serialized record per attachment. Re-read on writes so two open
  // readers of the same attachment do not overwrite each other's changes.
  class Store {
    constructor(prefs, item) {
      this.prefs = prefs;
      // Keep the original storage key so upgrades retain all existing bookmarks.
      this.key = "extensions.figurepeek.marks.v1." + item.libraryID + "." + item.key;
    }
    read() {
      const data = JSON.parse(this.prefs.getStringPref(this.key, '{"next":1,"list":[]}'));
      if (!Array.isArray(data?.list) || !Number.isSafeInteger(data.next) || data.next < 1 ||
          !data.list.every(p=>valid(p) && Number.isSafeInteger(p.id) && p.id>0 &&
            p.id < data.next && typeof p.name==="string")) {
        throw Error("重点数据异常，已保留原记录");
      }
      return data;
    }
    write(data) {
      const raw=JSON.stringify(data);
      if (raw.length>180000) throw Error("这篇论文的重点列表已满");
      this.prefs.setStringPref(this.key,raw);
    }
    add(anchor) {
      if (!valid(anchor)) throw Error("请先打开 PDF 页面");
      const data=this.read();
      const mark={...anchor,id:data.next++,name:""};
      data.list.push(mark);
      this.write(data);
      return mark;
    }
    change(id, name) {
      const data=this.read(), i=data.list.findIndex(p=>p.id===id);
      if(i===-1) throw Error("此重点已移除");
      if(name===null) data.list.splice(i,1);
      else data.list[i].name=name.trim().slice(0,48);
      this.write(data);
    }
    clear(snapshot) {
      if (JSON.stringify(this.read()) !== snapshot) {
        throw Error("重点列表已变动，请重新打开后再清空");
      }
      this.write({next:1,list:[]});
    }
  }

  // x,y are PDF points. u,v are fractions of the visible scroll area, so
  // changing zoom or opening a sidebar does not turn a coordinate into a page jump.
  function capture(pv) {
    const sc=pv.container, box=sc.getBoundingClientRect();
    if (!sc.clientWidth || !sc.clientHeight) throw Error("请先展开阅读区");
    const x=box.left+sc.clientWidth/2, y=box.top+sc.clientHeight/2;
    let best=Infinity, result;
    const visible=pv._getVisiblePages?.().views || [];
    for(let i=0;i<Math.max(1,visible.length);i++){
      const page=(visible[i]?.id || pv.currentPageNumber)-1;
      const pg=pv.getPageView(page);
      if (!pg?.div || !pg.viewport) continue;
      const b=pg.div.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      const px=clamp(x,b.left,b.right), py=clamp(y,b.top,b.bottom);
      const distance=Math.hypot(px-x,py-y);
      if (distance>=best) continue;
      best=distance;
      const [dx,dy]=pg.viewport.convertToPdfPoint(px-b.left,py-b.top);
      result={page,x:round(dx),y:round(dy),u:round((px-box.left)/sc.clientWidth),v:round((py-box.top)/sc.clientHeight)};
    }
    if (!valid(result)) throw Error("页面正在载入，请稍后重试");
    return result;
  }

  function locate(pv, a) {
    const pg=pv.getPageView(a.page);
    if(!pg?.viewport || !pg.div) throw Error("找不到记录的页面");
    const b=pg.div.getBoundingClientRect();
    const [x,y]=pg.viewport.convertToViewportPoint(a.x,a.y);
    return {x:x+b.left,y:y+b.top,ready:!!(b.width&&b.height)};
  }

  function seek(pv,a) {
    if(!valid(a) || !pv.getPageView(a.page)) throw Error("记录的页面不存在");
    const sc=pv.container, box=sc.getBoundingClientRect();
    if(!locate(pv,a).ready) pv.currentPageNumber=a.page+1;
    const p=locate(pv,a);
    if(!p.ready) throw Error("目标页尚未就绪");
    sc.scrollLeft = Math.round(sc.scrollLeft+p.x-box.left-sc.clientWidth*a.u);
    sc.scrollTop = Math.round(sc.scrollTop+p.y-box.top-sc.clientHeight*a.v);
  }

  class Trips {
    constructor(pv) {this.pv=pv; this.stack=[];this.pending=null;}
    remember(here) {
      this.stack.push(here);
      if(this.stack.length>100)this.stack.shift();
    }
    beginJump() {
      this.pending=null;
      const sc=this.pv.container;
      this.pending={here:capture(this.pv),left:sc.scrollLeft,top:sc.scrollTop};
    }
    commitJump() {
      const from=this.pending, sc=this.pv.container;
      if(!from || (sc.scrollTop===from.top && sc.scrollLeft===from.left)) return false;
      this.pending=null;
      this.remember(from.here);
      return true;
    }
    go(a) {
      this.pending=null;
      const here=capture(this.pv);
      seek(this.pv,a);
      this.remember(here);
    }
    back() {
      this.pending=null;
      const a=this.stack.at(-1);
      if(!a) return;
      seek(this.pv,a);
      return this.stack.pop();
    }
  }
  const css = [
    '#pickSurface{position:fixed;background:transparent;cursor:crosshair;touch-action:none;user-select:none;pointer-events:auto}#dock,#menu,#tip{z-index:1}',
    ':host{all:initial;--bg:#fff;--ink:#222d40;--sub:#5b687c;--line:#dce2ea;--hover:#edf3fd;--blue:#2454b8;--warn:#b12b39;--lit:#fff2ce;font:13px/1.4 "Segoe UI","Microsoft YaHei",sans-serif;color:var(--ink)}',
    '*{box-sizing:border-box} [hidden]{display:none!important} button,input{font:inherit;color:inherit} button{appearance:none;cursor:pointer;border:0;border-radius:6px;background:transparent;padding:6px 9px;white-space:nowrap}button:hover{background:var(--hover)}button:focus-visible,input:focus{outline:2px solid var(--blue);outline-offset:-2px}',
    '.row{display:flex;gap:4px;align-items:center}.box{border:1px solid var(--line);background:var(--bg);box-shadow:0 3px 15px #0c1a3520;border-radius:11px}',
    '#dock{padding:3px;justify-content:flex-end;position:absolute;bottom:0;right:0}#toggle{font-weight:600}#back{color:var(--blue);font-weight:600}#count{background:var(--hover);color:var(--blue);padding:1px 6px;border-radius:8px;font-size:12px;margin-left:4px}',
    '#menu{position:absolute;right:0;bottom:44px;width:298px;display:flex;flex-direction:column;padding:11px;gap:9px}header strong,.grow{flex:1;min-width:0}header strong{padding-left:5px;font-size:14px} #close{padding:1px 7px;font-size:17px}',
    '#add,#pick{flex:1;padding:7px;background:var(--hover);color:var(--blue);font-weight:600}#pick{background:#2558bf;color:#fff} #add:hover,#pick:hover{filter:brightness(.93)}',
    '#list{overflow:auto;overscroll-behavior:contain;min-height:0} .entry{padding:3px 0;border-top:1px solid var(--line)} .go{text-align:left;display:flex;align-items:center;gap:7px;min-width:0;flex:1;padding:8px 6px} .go span{overflow:hidden;text-overflow:ellipsis} .go b{font-weight:600} .go small{margin-left:auto;font-size:12px;color:var(--sub)} .more{padding:4px;color:var(--sub)}',
    '.edit{flex-wrap:wrap;padding:6px 1px}.edit input{width:100%;background:var(--bg);border:1px solid var(--line);border-radius:5px;padding:6px}.danger{color:var(--warn)}.save{color:var(--blue)} .hint{text-align:center;color:var(--sub);font-size:12px;padding:9px 2px}',
    '#tip{background:var(--ink);color:var(--bg);position:absolute;bottom:45px;right:0;width:max-content;max-width:270px;border-radius:8px;padding:7px 11px;pointer-events:none}#dot{width:20px;height:20px;border-radius:50%;position:fixed;pointer-events:none;transform:translate(-50%,-50%);border:2px solid #ea8c00;background:#ffcd4644;box-shadow:0 0 0 6px #ffcb4b40}',
    '#clear,.remove{font-size:12px;font-weight:500;padding:4px 5px}#confirmBox{padding:6px 4px;justify-content:flex-end;flex-wrap:wrap}#question{width:100%;margin:0 0 4px 4px}#confirmClear{color:white;background:#b12b39}#confirmClear:hover{background:#951c2a}',
    '@media(prefers-color-scheme:dark){:host{--ink:#edf2ff;--bg:#242831;--line:#444d60;--blue:#9bbdff;--hover:#313e56;--sub:#b3bed1;--warn:#ff9595}}'
  ].join("");
  const markup = '<style>'+css+'</style>'+
    '<div id="pickSurface" hidden></div>'+
    '<div id="dock" class="box row"><button id="back" hidden>↶ 返回原位置</button><button id="toggle" aria-expanded="false">重点<span id="count">0</span></button></div>'+
    '<div class="box" id="menu" hidden><header class="row"><strong>本篇重点</strong><button id="clear" class="danger" hidden>清空全部重点</button><button id="close" aria-label="关闭">×</button></header>'+
    '<div id="tools" class="row"><button id="add" title="保存当前阅读视野">＋ 记录当前</button><button id="pick">点选位置</button></div>'+
    '<div id="confirmBox" class="row" hidden><div id="question"></div><button id="cancelClear">取消</button><button id="confirmClear">确认清空</button></div>'+
    '<div id="list"></div></div><div id="tip" role="status" hidden></div><div id="dot" hidden></div>';

  class ReadingMarks {
    constructor(v,plugin,item){
      this.v=v;
      this.plugin=plugin;
      this.store=new Store(plugin.Services.prefs,item);
      this.trip=new Trips(v.app.pdfViewer);
      this.frame=v.view._iframe;
      // renderToolbar may pass an unwrapped document from another realm.
      this.doc=plugin._readerDocument(v.readerState.reader) || v.readerState.doc;
      this.win=this.doc.defaultView;
      this.off=[];
      this.host=this.doc.createElement("div");
      this.host.className="fp-reading-marks";
      this.host.style.cssText="position:fixed;z-index:2147483646;width:0;height:0";
      this.root=this.host.attachShadow({mode:"open"});
      this.root.innerHTML=markup;
      this.get=id=>this.root.getElementById(id);
      this.menu=this.get("menu");
      this.list=this.get("list");
      this.toggle=this.get("toggle");
      this.count=this.get("count");
      this.back=this.get("back");
      this.tip=this.get("tip");
      this.dot=this.get("dot");
      this.surface=this.get("pickSurface");
      this.doc.body.append(this.host);
      try{
        this.layout();
        this.bind();
        this.safe(()=>this.refresh());
      }catch(e){this.destroy();throw e;}
    }
    listen(node,type,fn,capture=false){
      node.addEventListener(type,fn,capture);
      this.off.push(()=>node.removeEventListener(type,fn,capture));
    }
    layout(){
      const b=this.frame.getBoundingClientRect();
      this.host.hidden= !(b.width>120 && b.height>70);
      this.host.style.left=Math.round(b.right-22)+"px";
      this.host.style.top=Math.round(b.bottom-19)+"px";
      if(this.picking){
        const style=this.surface.style;
        style.left=b.left+"px";style.top=b.top+"px";
        style.width=b.width+"px";style.height=b.height+"px";
      }
      this.menu.style.width=Math.min(298,Math.max(170,b.width-32))+"px";
      this.menu.style.maxHeight=Math.max(124,b.height-76)+"px";
    }
    safe(fn){
      try{fn();}
      catch(e){
        this.plugin._reportError(e);
        this.close();
        this.notice("操作未完成 · "+String(e.message||e).slice(0,60),4000);
      }
    }
    bind(){
      const win=this.v.window;
      this.listen(this.win,"resize",()=>this.layout());
      this.listen(win,"resize",()=>this.layout());
      this.listen(this.root,"pointerdown",e=>e.stopPropagation());
      this.listen(this.root,"click",e=>{
        e.stopPropagation();
        const button=e.target.closest?.("button");
        if(button)this.safe(()=>this.action(button));
      });
      this.listen(this.root,"keydown",e=>{
        e.stopPropagation();
        if(e.key==="Escape"){e.preventDefault();this.close();}
        if(e.key==="Enter" && e.target.tagName==="INPUT"){
          e.preventDefault();
          this.safe(()=>this.action(e.target.parentElement.querySelector(".save")));
        }
      });
      // Zotero 10 starts its selection on mousedown but ends it on pointerup.
      // Keep the entire pick (including click) outside the PDF frame. Never
      // suppress a pointerup that belongs to Zotero's own selection handler.
      this.listen(win,"pointerdown",()=>{
        if(!this.menu.hidden)this.close();
      },true);
      this.listen(this.surface,"mousedown",e=>e.preventDefault());
      this.listen(this.surface,"click",e=>{
        if(!this.picking || e.button!==0)return;
        e.preventDefault();e.stopPropagation();
        this.safe(()=>{
          const b=this.frame.getBoundingClientRect();
          const clientX=e.clientX-b.left, clientY=e.clientY-b.top;
          const target=win.document.elementFromPoint(clientX,clientY);
          const loc=this.plugin._pointerLocation(this.v,{clientX,clientY,target});
          if(!loc){this.notice("请在 PDF 页面内点选位置",0);return;}
          this.add({page:loc.pageIndex,x:round(loc.point.x),y:round(loc.point.y),u:.5,v:.38});
        });
      });
      this.listen(this.surface,"wheel",e=>{
        if(e.ctrlKey||e.metaKey)return;
        e.preventDefault();e.stopPropagation();
        const sc=this.trip.pv.container;
        const unit=e.deltaMode===1?16:e.deltaMode===2?sc.clientHeight:1;
        sc.scrollTop+=unit*e.deltaY;
        sc.scrollLeft+=unit*e.deltaX;
      });
      const escape=e=>{
        if(e.key==="Escape" && (this.picking || !this.menu.hidden)){
          e.preventDefault();e.stopImmediatePropagation();this.close();
        }
      };
      this.listen(win,"keydown",escape,true);
      this.listen(this.win,"keydown",escape,true);
      this.listen(this.trip.pv.container,"scroll",()=>{
        this.commitJump();
        this.reposition();
      },false);
      try {this.observeNavigation();}
      catch(e) {this.plugin._debug("PDF 跳转监听不可用 "+e.message);}
    }
    commitJump(){
      if(this.trip.commitJump()){
        clearTimeout(this.jumpTimer);
        this.syncBack();
      }
    }
    observeNavigation(){
      const win=this.v.window;
      const readerWindow=this.win.wrappedJSObject || this.win;
      if(!readerWindow.PaperHopNavigation?.observe){
        this.plugin.Services.scriptloader.loadSubScript(this.plugin.rootURI+"navigation-bridge.js",this.win,"UTF-8");
      }
      const detach=readerWindow.PaperHopNavigation.observe(this.v.view);
      this.off.push(()=>detach());
      const cancel=()=>{
        this.commitJump();
        this.trip.pending=null;
        clearTimeout(this.jumpTimer);
      };
      this.listen(win,"paperhop-before-jump",()=>{
        cancel();
        try {this.trip.beginJump();}
        catch(_){return;}
        // Wait for an actual position change, including asynchronous PDF
        // destinations. A failed or stationary navigation adds no history.
        this.jumpTimer=setTimeout(()=>{this.trip.pending=null;},1800);
      });
      for(const target of [win,this.win]){
        for(const type of ["wheel","pointerdown","keydown"]){
          this.listen(target,type,cancel,true);
        }
      }
    }
    action(button){
      const action=button.id || button.dataset.action;
      const id=Number(button.dataset.id);
      switch(action){
        case "toggle":
          if(!this.menu.hidden || this.picking)return this.close();
          this.layout(); this.refresh();
          this.tip.hidden=true;this.menu.hidden=false;
          this.toggle.setAttribute("aria-expanded","true");
          return;
        case "close": return this.close();
        case "add": return this.add(capture(this.trip.pv));
        case "pick":
          this.close();this.picking=true;
          this.layout();this.surface.hidden=false;
          this.toggle.textContent="取消点选";
          this.notice("在 PDF 上单击要记录的位置",0);
          return;
        case "back":{
          const previous=this.trip.back();
          this.close();this.syncBack();
          if(previous)this.notice("已返回 · 第 "+(previous.page+1)+" 页");
          return;
        }
        case "go":{
          const mark=this.store.read().list.find(p=>p.id===id);
          if(!mark)throw Error("此重点已移除");
          this.trip.go(mark);
          this.close();this.syncBack();this.flash(mark);
          this.notice("重点 "+id+" · 第 "+(mark.page+1)+" 页");
          return;
        }
        case "edit":return this.refresh(id);
        case "save":this.store.change(id,this.list.querySelector("input").value);break;
        case "delete":this.store.change(id,null);break;
        case "clear":{
          const data=this.store.read();
          if(!data.list.length)return this.refresh();
          this.clearSnapshot=JSON.stringify(data);
          this.get("clear").hidden=this.get("tools").hidden=this.list.hidden=true;
          this.get("question").textContent="删除本篇全部 "+data.list.length+" 个重点及备注？";
          this.get("confirmBox").hidden=false;
          this.get("cancelClear").focus();
          return;
        }
        case "cancelClear":break;
        case "confirmClear":this.store.clear(this.clearSnapshot);break;
        case "cancel":break;
        default:return;
      }
      this.refresh();
    }
    syncBack(){
      const n=this.trip.stack.length;
      this.back.hidden=!n;
      this.back.textContent="↶ 返回原位置"+(n>1?" ("+n+")":"");
    }
    close(){
      this.clearSnapshot=null;
      this.surface.hidden=true;
      this.menu.hidden=true;this.tip.hidden=true;
      this.dot.hidden=true;this.point=null;
      this.toggle.setAttribute("aria-expanded","false");
      if(this.picking){
        this.picking=false;
        this.toggle.textContent="重点";
        this.toggle.append(this.count);
      }
    }
    add(anchor){
      const mark=this.store.add(anchor);
      this.close();
      this.get("count").textContent=String(this.store.read().list.length);
      this.flash(mark);this.notice("已记下重点 "+mark.id+" · 第 "+(mark.page+1)+" 页");
    }
    refresh(editID){
      const marks=this.store.read().list;
      this.clearSnapshot=null;
      this.get("confirmBox").hidden=true;
      this.get("clear").hidden=!marks.length;
      this.get("tools").hidden=this.list.hidden=false;
      this.count.textContent=String(marks.length);
      const top=this.list.scrollTop;
      this.list.replaceChildren();
      const el=(parent,tag,cls,text)=>{
        const n=this.doc.createElement(tag);
        if(cls)n.className=cls;
        if(text)n.textContent=text;
        parent.append(n);return n;
      };
      if(!marks.length)el(this.list,"div","hint","点选某一行，或保存当前阅读位置");
      for(const m of marks){
        const row=el(this.list,"div","row entry");
        const btn=(action,cls,text)=>{
          const b=el(row,"button",cls,text);
          b.dataset.id=m.id;b.dataset.action=action;
          return b;
        };
        if(m.id===editID){
          row.classList.add("edit");
          const input=el(row,"input");
          input.maxLength=48;input.value=m.name;input.placeholder="重点 "+m.id+" 的备注（选填）";
          btn("delete","danger","删除");
          el(row,"span","grow");
          btn("cancel","","取消");btn("save","save","保存");
        }else{
          const go=btn("go","go");
          el(go,"b","","重点 "+m.id);
          el(go,"span","",m.name);
          el(go,"small","","第 "+(m.page+1)+" 页");
          go.title=m.name || "跳转到重点 "+m.id;
          btn("edit","more","编辑").title="编辑备注";
          btn("delete","danger remove","删除").title="删除重点 "+m.id;
        }
      }
      this.list.scrollTop=top;
      if(editID){
        const input=this.list.querySelector("input");
        input?.focus();input?.select();
      }
    }
    notice(text,ms=1600){
      clearTimeout(this.timer);
      this.tip.textContent=text;this.tip.hidden=false;
      if(ms)this.timer=setTimeout(()=>{this.tip.hidden=true;},ms);
    }
    reposition(){
      if(!this.point)return;
      const b=this.frame.getBoundingClientRect();
      const p=locate(this.trip.pv,this.point);
      this.dot.hidden=!p.ready||p.x<0||p.y<0||p.x>b.width||p.y>b.height;
      this.dot.style.left=(b.left+p.x)+"px";this.dot.style.top=(b.top+p.y)+"px";
    }
    flash(a){
      clearTimeout(this.markerTimer);
      this.point=a;this.reposition();
      this.markerTimer=setTimeout(()=>{this.point=null;this.dot.hidden=true;},FLASH_MS);
    }
    destroy(){
      clearTimeout(this.jumpTimer);
      this.trip.pending=null;
      clearTimeout(this.timer);clearTimeout(this.markerTimer);
      for(const remove of this.off.splice(0)){try{remove();}catch(_){}}
      this.host.remove();
    }
  }
  if(typeof module==="object" && module.exports)module.exports={ReadingMarks,Store,Trips,capture,seek,locate};
  else root.ReadingMarks=ReadingMarks;
})(globalThis);
