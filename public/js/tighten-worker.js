import { tighten } from './tighten.js?v=2';
onmessage = ({ data }) => postMessage({ out: tighten({ ...data, log: l => postMessage({ log: l }), onProgress: p => postMessage({ p }) }) });
