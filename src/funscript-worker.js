import { compileImport, importHeatmap } from './funscript-convert.js';
self.onmessage = ({ data }) => { try { const result=compileImport(data.project,{interval:data.interval});postMessage({...result,heatmap:importHeatmap(data.project,result.pattern)}); } catch(error) { postMessage({error:error.message}); } };
