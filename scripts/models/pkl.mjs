// A small Python pickle reader (protocols 2-4), enough for model files of numpy arrays (FLAME): numpy arrays come back
// as { dtype, shape, data (a typed array) }, other objects as { cls, args, state }. It builds data only: no class is
// ever run. node pkl.mjs FILE: prints the top-level keys with each array's shape.
import { readFileSync } from 'node:fs';

export function readPickle(buf) {
  const b = Buffer.from(buf); let p = 0; const stack = [], marks = [], memo = new Map();
  const u8 = () => b[p++], u16 = () => { const v = b.readUInt16LE(p); p += 2; return v; }, u32 = () => { const v = b.readUInt32LE(p); p += 4; return v; }, i32 = () => { const v = b.readInt32LE(p); p += 4; return v; };
  const line = () => { const e = b.indexOf(10, p); const s = b.subarray(p, e).toString('latin1'); p = e + 1; return s; };
  const popMark = () => { const m = marks.pop(); return stack.splice(m); };
  const glob = (mod, name) => ({ global: `${mod}.${name}` });
  const DT = { '<f8': Float64Array, '<f4': Float32Array, '<i8': BigInt64Array, '<i4': Int32Array, '<u4': Uint32Array, '<i2': Int16Array, '<u1': Uint8Array, '|u1': Uint8Array, '|b1': Uint8Array, '<u8': BigUint64Array };
  const reduce = (fn, args) => {
    const g = fn?.global;
    if (g && /multiarray\._reconstruct$/.test(g)) return { ndarray: true };
    if (g && /_frombuffer$/.test(g)) { // (buffer, dtype, shape, order)
      const [buf, dt, shape, order] = args, d = dt.dtype, key = DT[d] ? d : `<${d.replace(/^[<>|=]/, '')}`, T = DT[key] || Float64Array;
      const data = new T(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      return { dtype: key, shape, fortran: order === 'F', data };
    }
    if (g && /numpy\.dtype$/.test(g)) return { dtype: args[0] };
    if (g && /_codecs\.encode$/.test(g)) return Buffer.from(args[0], 'latin1');
    if (g && /scipy\.sparse/.test(g)) return { cls: g, args };
    return { cls: g, args };
  };
  const build = (obj, state) => {
    if (obj?.ndarray) { // state: (version, shape, dtype, fortran, raw)
      const [, shape, dt, fortran, raw] = state, code = (dt.dtype.length === 2 ? '<' : '') + dt.dtype, endian = dt.state?.[1] || '<', key = `${endian === '|' ? '|' : '<'}${dt.dtype.replace(/^[<>|=]/, '')}`;
      const T = DT[key] || DT[`<${dt.dtype}`] || Float64Array, bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(raw, 'latin1');
      const data = new T(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      return Object.assign(obj, { ndarray: undefined, dtype: key, shape, fortran: !!fortran, data, code });
    }
    if (obj && typeof obj === 'object') obj.state = state;
    return obj;
  };
  for (;;) {
    const op = String.fromCharCode(u8());
    switch (op) {
      case '\x80': u8(); break; // PROTO
      case '\x95': p += 8; break; // FRAME
      case '}': stack.push({}); break; case ']': stack.push([]); break; case ')': stack.push([]); break;
      case '(': marks.push(stack.length); break;
      case 'N': stack.push(null); break; case '\x88': stack.push(true); break; case '\x89': stack.push(false); break;
      case 'K': stack.push(u8()); break; case 'M': stack.push(u16()); break; case 'J': stack.push(i32()); break;
      case 'G': { const v = b.readDoubleBE(p); p += 8; stack.push(v); break; }
      case '\x8a': { const n = u8(); let v = 0n; for (let k = 0; k < n; k++) v |= BigInt(b[p + k]) << BigInt(8 * k); p += n; stack.push(Number(v)); break; }
      case 'X': { const n = u32(); stack.push(b.subarray(p, p + n).toString('utf8')); p += n; break; }
      case '\x8c': { const n = u8(); stack.push(b.subarray(p, p + n).toString('utf8')); p += n; break; }
      case 'T': { const n = u32(); stack.push(b.subarray(p, p + n).toString('latin1')); p += n; break; }
      case 'U': { const n = u8(); stack.push(b.subarray(p, p + n).toString('latin1')); p += n; break; }
      case 'B': { const n = u32(); stack.push(Buffer.from(b.subarray(p, p + n))); p += n; break; }
      case 'C': { const n = u8(); stack.push(Buffer.from(b.subarray(p, p + n))); p += n; break; }
      case '\x8e': { const n = Number(b.readBigUInt64LE(p)); p += 8; stack.push(Buffer.from(b.subarray(p, p + n))); p += n; break; }
      case '\x96': { const n = Number(b.readBigUInt64LE(p)); p += 8; stack.push(Buffer.from(b.subarray(p, p + n))); p += n; break; } // BYTEARRAY8
      case '\x8d': { const n = Number(b.readBigUInt64LE(p)); p += 8; stack.push(b.subarray(p, p + n).toString('utf8')); p += n; break; }
      case '\x98': case '\x97': break; // READONLY_BUFFER (no-op on our buffers)
      case '\x8f': stack.push(new Set()); break; case '\x90': { const items = popMark(); for (const v of items) stack.at(-1).add(v); break; }
      case 'V': stack.push(line()); break;
      case 'c': { const mod = line(), name = line(); stack.push(glob(mod, name)); break; }
      case '\x93': { const name = stack.pop(), mod = stack.pop(); stack.push(glob(mod, name)); break; }
      case 't': { const items = popMark(); stack.push(items); break; }
      case '\x85': stack.push([stack.pop()]); break;
      case '\x86': { const b2 = stack.pop(), a = stack.pop(); stack.push([a, b2]); break; }
      case '\x87': { const c = stack.pop(), b2 = stack.pop(), a = stack.pop(); stack.push([a, b2, c]); break; }
      case 'q': memo.set(u8(), stack.at(-1)); break; case 'r': memo.set(u32(), stack.at(-1)); break; case '\x94': memo.set(memo.size, stack.at(-1)); break;
      case 'h': stack.push(memo.get(u8())); break; case 'j': stack.push(memo.get(u32())); break;
      case 'R': { const args = stack.pop(), fn = stack.pop(); stack.push(reduce(fn, args)); break; }
      case '\x81': { const args = stack.pop(), cls = stack.pop(); stack.push(reduce(cls, args)); break; }
      case 'b': { const state = stack.pop(), obj = stack.pop(); stack.push(build(obj, state)); break; }
      case 's': { const v = stack.pop(), k = stack.pop(); stack.at(-1)[k] = v; break; }
      case 'u': { const items = popMark(), d = stack.at(-1); for (let k = 0; k < items.length; k += 2) d[items[k]] = items[k + 1]; break; }
      case 'a': { const v = stack.pop(); stack.at(-1).push(v); break; }
      case 'e': { const items = popMark(); stack.at(-1).push(...items); break; }
      case '0': stack.pop(); break;
      case '.': return stack.pop();
      default: throw new Error(`pickle opcode ${op.charCodeAt(0).toString(16)} at ${p - 1} not handled`);
    }
  }
}

if (process.argv[1]?.endsWith('pkl.mjs') && process.argv[2]) {
  const o = readPickle(readFileSync(process.argv[2]));
  for (const [k, v] of Object.entries(o)) console.log(k, v?.shape ? `${v.dtype} ${JSON.stringify(v.shape)}` : v?.cls || typeof v);
}
