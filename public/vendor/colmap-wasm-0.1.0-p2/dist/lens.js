// splatlet patch (2026-12-26): a lens that is already known. The build takes none: it guesses 1.2 times the long side and works one out from the pairs, checking them far more loosely.
// The camera is a row of COLMAP's own SQLite database, in memory: its focal is written over the guess and its prior_focal_length turned from 0 to 1, as `colmap feature_extractor` does for
// a lens it was given. In the row's header the flag's type is 8 (the number 0) or 9 (the number 1), after 60 (the 24 bytes of parameters). Returns how many copies of the row were changed.
export function giveLens(heap, width, height, focal) {
    const row = new Uint8Array(new Float64Array([1.2 * Math.max(width, height), width / 2, height / 2]).buffer), v = new DataView(heap.buffer, heap.byteOffset, heap.byteLength);
    let n = 0;
    for (let i = heap.indexOf(row[7]); i >= 0; i = heap.indexOf(row[7], i + 1)) {
        const p = i - 7;
        if (p < 14 || !row.every((b, k) => heap[p + k] === b)) continue;
        for (let k = p - 1; k > p - 14; k--) if (heap[k] === 8 && heap[k - 1] === 60) { heap[k] = 9; v.setFloat64(p, focal, true); n++; break; }
    }
    return n;
}
