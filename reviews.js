const R="dhananjaysarn/meshlink",$=i=>document.getElementById(i);
$("f").onsubmit=e=>{e.preventDefault();location.href="https://github.com/"+R+"/issues/new?title="+encodeURIComponent("[Review "+$("r").value+"/5] "+$("t").value)+"&body="+encodeURIComponent($("x").value)};
fetch("https://api.github.com/repos/"+R+"/issues?state=open&per_page=100").then(r=>{if(!r.ok)throw 0;return r.json()}).then(all=>{
 const v=all.map(i=>({i,m:i.title.match(/^\[Review ([1-5])\/5\]\s*(.*)/)})).filter(x=>x.m&&!x.i.pull_request);
 $("sum").textContent=v.length?"Average "+(v.reduce((s,x)=>s+ +x.m[1],0)/v.length).toFixed(1)+" out of 5 from "+v.length+" review(s)":"No reviews yet. Be the first.";
 for(const {i,m} of v){const d=document.createElement("div");d.className="card";for(const [tag,text] of [["b","★".repeat(+m[1])+"☆".repeat(5-m[1])+"  "+m[2]],["p",i.body||""],["small",i.user.login+", "+i.created_at.slice(0,10)]]){const el=document.createElement(tag);el.textContent=text;d.append(el)}$("list").append(d)}
}).catch(()=>$("sum").textContent="Reviews could not be loaded right now. Try again later.");