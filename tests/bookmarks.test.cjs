const test=require("node:test");
const assert=require("node:assert/strict");
const {Store,Trips,seek,capture}=require("../bookmarks.js");
function fixture(){
  const storage=new Map();
  const prefs={
    getStringPref:(k,d)=>storage.get(k)??d,
    setStringPref:(k,s)=>storage.set(k,s)
  };
  const store=(key="SAMPLE",libraryID=1)=>new Store(prefs,{libraryID,key});
  const sc={clientHeight:360,clientWidth:480,scrollTop:80,scrollLeft:3,
    getBoundingClientRect(){return {left:16,top:32};}};
  const pv={
    container:sc, zoom:1,
    _getVisiblePages(){return {views:[{id:Math.floor((sc.scrollTop+180)/(800*this.zoom))+1}]};},
    getPageView(i){
      const s=this.zoom;
      if(i<0||i>8)return;
      return {div:{getBoundingClientRect(){
        const top=32+800*s*i-sc.scrollTop, left=16-sc.scrollLeft;
        return {top,left,right:left+600*s,bottom:top+800*s,width:600*s,height:800*s};}},
        viewport:{convertToPdfPoint:(x,y)=>[x/s,800-y/s],
          convertToViewportPoint:(x,y)=>[x*s,(800-y)*s]}};
    }
  };
  return {storage,store,pv,sc};
}
test("different positions on a single page, other pages and reverse navigation",()=>{
  const {pv,sc}=fixture(), trips=new Trips(pv);
  const a=capture(pv);
  sc.scrollTop=370;const b=capture(pv);
  sc.scrollTop=2887;sc.scrollLeft=47;
  trips.go(a);assert.equal(sc.scrollTop,80);
  trips.go(b);assert.equal(sc.scrollTop,370);
  trips.back();assert.equal(sc.scrollTop,80);
  trips.back();assert.equal(sc.scrollTop,2887);assert.equal(sc.scrollLeft,47);
  assert.equal(trips.back(),undefined);
});
test("PDF coordinates survive zoom and viewport size changes",()=>{
  const {pv,sc}=fixture();
  sc.scrollTop=1630;
  const a=capture(pv);
  pv.zoom=2;sc.clientHeight=460;sc.clientWidth=520;
  seek(pv,a);
  assert.deepEqual(capture(pv),a);
});
test("reopen, annotation, deletion, stable numbering and separate attachments",()=>{
  const {store,pv}=fixture(), a=store(), b=store();
  a.add(capture(pv));b.add(capture(pv));a.change(2," 方法 ");
  assert.equal(store().read().list[1].name,"方法");
  a.change(1,null);
  assert.equal(b.add(capture(pv)).id,3);
  assert.deepEqual(store().read().list.map(p=>p.id),[2,3]);
  assert.equal(store("OTHER").read().list.length,0);
  assert.equal(store("SAMPLE",2).read().list.length,0);
});
test("bad local data is preserved and missing page does not change history",()=>{
  const {store,pv,storage}=fixture(), s=store();
  storage.set(s.key,"invalid");
  assert.throws(()=>s.add(capture(pv)));
  assert.equal(storage.get(s.key),"invalid");
  const trips=new Trips(pv);
  assert.throws(()=>trips.go({...capture(pv),page:55}));
  assert.equal(trips.stack.length,0);
});
test("clear only resets the current attachment",()=>{
  const {store,pv}=fixture(), a=store(), b=store("SECOND");
  a.add(capture(pv));a.add(capture(pv));a.change(2,"备注");
  b.add(capture(pv));b.change(1,"保留");
  a.clear(JSON.stringify(a.read()));
  assert.deepEqual(a.read(),{next:1,list:[]});
  assert.equal(b.read().list[0].name,"保留");
  assert.equal(a.add(capture(pv)).id,1);
});
test("clear must not remove changes made after the confirmation opened",()=>{
  const {store,pv}=fixture(), a=store(), b=store();
  a.add(capture(pv));
  const snapshot=JSON.stringify(a.read());
  b.add(capture(pv));
  assert.throws(()=>a.clear(snapshot));
  assert.equal(a.read().list.length,2);
});

test("native jumps, intermediate scrolling and marked locations share one return stack",()=>{
  const {pv,sc}=fixture(), t=new Trips(pv);
  const first=capture(pv);
  t.beginJump();
  assert.equal(t.commitJump(),false);
  sc.scrollTop=190;
  assert.equal(t.commitJump(),true);
  sc.scrollTop=485;
  assert.equal(t.commitJump(),false);
  t.beginJump();
  sc.scrollTop=3330;
  assert.equal(t.commitJump(),true);
  t.go(first);
  assert.equal(t.stack.length,3);
  for(const y of [3330,485,80]){
    t.back(); assert.equal(sc.scrollTop,y);
    assert.equal(t.commitJump(),false);
  }
  assert.equal(t.stack.length,0);
});
test("a stationary jump never adds a duplicate when clicking a mark or returning",()=>{
  const {pv,sc}=fixture(), t=new Trips(pv);
  const a=capture(pv);
  sc.scrollTop=1100;
  t.beginJump();
  t.go(a);
  assert.equal(t.commitJump(),false);
  t.beginJump();
  t.back();
  assert.equal(t.commitJump(),false);
  assert.equal(sc.scrollTop,1100);
  assert.equal(t.stack.length,0);
});
test("horizontal navigation returns to the original column",()=>{
  const {pv,sc}=fixture(), t=new Trips(pv);
  t.beginJump();
  sc.scrollLeft=95;
  assert.equal(t.commitJump(),true);
  t.back();
  assert.equal(sc.scrollLeft,3);
});
test("navigation observer signals once per jump and restores the reader methods",()=>{
  const vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
  const context={};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","navigation-bridge.js"),"utf8"),context);
  const log=[];
  class ReaderView {
    navigate(location,options){return this.navigateToPosition(location.position,options);}
    navigateToPosition(pos){log.push(pos);return pos;}
  }
  const view=new ReaderView();
  view._iframeWindow={Event,dispatchEvent(e){log.push(e.type)}};
  const stop=context.PaperHopNavigation.observe(view);
  assert.equal(view.navigate({position:1}),1);
  view.navigate({position:2},{skipHistory:true});
  view.navigateToPosition(3,{block:"nearest"});
  view.navigateToPosition(4);
  stop();
  view.navigate({position:5});
  assert.equal(view.navigate,ReaderView.prototype.navigate);
  assert.equal(view.navigateToPosition,ReaderView.prototype.navigateToPosition);
  assert.deepEqual(log,["paperhop-before-jump",1,2,3,"paperhop-before-jump",4,5]);
});
