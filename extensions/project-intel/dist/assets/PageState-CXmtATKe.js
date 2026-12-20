import{c,r as o,j as t,H as i}from"./index-Caj4AorB.js";/**
 * @license lucide-react v1.48.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const n={name:"rotate-ccw",size:24,node:[["path",{d:"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8",key:"1357e3"}],["path",{d:"M3 3v5h5",key:"1xhq8a"}]]};n.node;const d=c(n);function m(e){o.useEffect(()=>{document.title=e?`${e} · Project Intel`:"Project Intel"},[e])}function x({what:e}){return t.jsxs("div",{role:"status",className:"p-8 text-muted",children:["Loading ",e,"…"]})}function u({title:e,error:s,onRetry:a}){const r=s instanceof Error?s.message:"Something went wrong.";return t.jsxs("div",{role:"alert",className:"seg-card flex flex-col items-start gap-2 rounded-xl p-5",children:[t.jsxs("div",{className:"flex items-center gap-2 font-semibold",children:[t.jsx(i,{"aria-hidden":"true",className:"size-4 text-red-700 dark:text-red-400"}),e]}),t.jsx("p",{className:"text-sm text-muted",children:r}),a&&t.jsxs("button",{type:"button",className:"btn",onClick:a,children:[t.jsx(d,{"aria-hidden":"true"})," Try again"]})]})}export{u as E,x as L,d as R,m as u};
