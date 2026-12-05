import jpeg from "jpeg-js";

const approaches = new Set(["7 Ave @ 32 St", "8th Ave @ 31st St", "8th Ave @ 33rd St"]);

// Match coarse background structure in separate parts of the street view.
// Omit the timestamp strip. A pan, zoom or obstruction can invalidate a pair.
function background(bytes) {
  const {width, height, data} = jpeg.decode(bytes, {useTArray: true});
  const regions = Array.from({length: 4}, () => []);
  for (let row = 0; row < 12; row++) {
    for (let col = 0; col < 16; col++) {
      const x0 = Math.floor(width * col / 16);
      const x1 = Math.floor(width * (col + 1) / 16);
      const y0 = Math.floor(height * (row + 1) / 14);
      const y1 = Math.floor(height * (row + 2) / 14);
      let sum = 0, count = 0;
      for (let y = y0; y < y1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          const i = 4 * (width * y + x);
          sum += (data[i] + 2 * data[i + 1] + data[i + 2]) / 4;
          count++;
        }
      }
      regions[(row >= 6 ? 2 : 0) + (col >= 8 ? 1 : 0)].push(sum / count);
    }
  }
  return regions;
}

function correlation(a, b) {
  const mean = values => values.reduce((s, v) => s + v, 0) / values.length;
  const ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    ab += x * y; aa += x * x; bb += y * y;
  }
  return ab / Math.sqrt(aa * bb);
}

export async function approachTraffic(rows, photos) {
  const latestSweep = rows.at(-1)?.sweep;
  const results = [];
  for (const intersection of approaches) {
    const pair = rows.filter(r => r.intersection === intersection).slice(-2);
    const [before, after] = pair;
    if (!after || after.sweep !== latestSweep || before.camera_id !== after.camera_id) continue;
    const usable = row => row.photo_sha256 && row.full_frame_counts && ["mixed", "sidewalk"].includes(row.review?.view);
    if (!pair.every(usable) || before.photo_sha256 === after.photo_sha256 || after.same_as_previous) continue;
    const images = await Promise.all(pair.map(row => photos.findOne({_id: row.photo_sha256})));
    if (images.some(photo => !photo)) continue;
    const [a, b] = images.map(photo => background(Buffer.from(photo.bytes.buffer)));
    const matching = a.filter((region, i) => correlation(region, b[i]) >= 0.8);
    if (matching.length < 3) continue;
    const previous = before.full_frame_counts.person ?? 0;
    const current = after.full_frame_counts.person ?? 0;
    results.push({intersection, previous_retrieved_at: before.observed_at, retrieved_at: after.observed_at,
      previous_visible_people: previous, visible_people: current, change: current - previous});
  }
  return results;
}
