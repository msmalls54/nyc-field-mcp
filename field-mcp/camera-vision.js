import cv from "@techstark/opencv-js";
import jpeg from "jpeg-js";
import { createHash } from "node:crypto";

const modelUrl = "https://huggingface.co/opencv/object_detection_yolox/resolve/78c368f74ce73ee28fc7a1be418a598c71b58b52/object_detection_yolox_2022nov.onnx";
const modelHash = "c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063";
const classes = new Map([[0, "person"], [1, "bicycle"], [2, "car"], [3, "motorcycle"], [5, "bus"], [7, "truck"]]);
const minimumScore = 0.45;
const reviewScore = 0.30;
const motorVehicles = new Set(["car", "truck", "bus"]);
let loading;

async function loadModel() {
  const response = await fetch(modelUrl, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error("The OpenCV detector weights are unavailable.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== modelHash) throw new Error("Detector weights failed verification.");
  if (!cv.Mat) await new Promise(resolve => cv.then(() => resolve()));
  cv.FS_createDataFile("/", "field-yolox.onnx", bytes, true, false, false);
  try {
    return cv.readNetFromONNX("field-yolox.onnx");
  } finally {
    cv.FS_unlink("/field-yolox.onnx");
  }
}

function overlap(a, b) {
  const w = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const h = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const area = box => (box[2] - box[0]) * (box[3] - box[1]);
  return w * h / (area(a) + area(b) - w * h);
}

// The OpenCV Zoo YOLOX export returns one row per grid cell at three strides.
function decodeBoxes(data, ratio, width, height) {
  const candidates = [];
  let offset = 0;
  for (const stride of [8, 16, 32]) {
    const grid = 640 / stride;
    for (let y = 0; y < grid; y++) {
      for (let x = 0; x < grid; x++, offset += 85) {
        const objectness = data[offset + 4];
        if (objectness < reviewScore) continue;
        let best = 0;
        for (let i = 1; i < 80; i++) {
          if (data[offset + 5 + i] > data[offset + 5 + best]) best = i;
        }
        const label = classes.get(best);
        const score = objectness * data[offset + 5 + best];
        if (!label || score < reviewScore) continue;
        const cx = (data[offset] + x) * stride / ratio;
        const cy = (data[offset + 1] + y) * stride / ratio;
        const halfW = Math.exp(data[offset + 2]) * stride / (2 * ratio);
        const halfH = Math.exp(data[offset + 3]) * stride / (2 * ratio);
        const box = [Math.max(0, cx-halfW), Math.max(0, cy-halfH), Math.min(width-1, cx+halfW), Math.min(height-1, cy+halfH)].map(Math.round);
        if (box[0] < box[2] && box[1] < box[3]) candidates.push({ label, score, box });
      }
    }
  }
  const kept = [];
  for (const item of candidates.sort((a,b) => b.score - a.score)) {
    if (!kept.some(other => other.label === item.label && overlap(other.box, item.box) > 0.5)) kept.push(item);
  }
  return kept;
}

function infer(model, rgb) {
  const {cols:width, rows:height} = rgb;
  const ratio = 640 / Math.max(width,height);
  const resources = [];
  const keep = mat => { resources.push(mat); return mat; };
  try {
    const scaled = keep(new cv.Mat());
    cv.resize(rgb, scaled, new cv.Size(Math.floor(width*ratio),Math.floor(height*ratio)), 0,0,cv.INTER_LINEAR);
    const input = keep(new cv.Mat(640,640,cv.CV_8UC3,new cv.Scalar(114,114,114)));
    const region = keep(input.roi(new cv.Rect(0,0,scaled.cols,scaled.rows)));
    scaled.copyTo(region);
    model.setInput(keep(cv.blobFromImage(input)));
    const output = keep(model.forward());
    if (output.data32F.length !== 8400*85) throw new Error("Unexpected detector output.");
    return decodeBoxes(output.data32F,ratio,width,height);
  } finally {
    for (const mat of resources.reverse()) mat.delete();
  }
}

function resolveVehicleDuplicates(items) {
  const kept = [];
  for (const item of items) {
    if (motorVehicles.has(item.label)) {
      const same = kept.find(other => (motorVehicles.has(other.label) || other.label === "vehicle") &&
        overlap(item.box,other.box) >= 0.72);
      if (same) {
        if (item.label !== same.label && same.score - item.score < 0.20) same.label = "vehicle";
        continue;
      }
    }
    kept.push({...item});
  }
  return kept;
}

function inspectPeople(model, rgb, candidates) {
  const uncertain = candidates.filter(item => item.label === "person" && item.score < minimumScore &&
    item.box[3] - item.box[1] < rgb.rows * 0.20);
  if (!uncertain.length) return [];
  const [x1,y1,x2,y2] = uncertain[0].box;
  const w = Math.max(1, Math.round(rgb.cols*0.6)), h = Math.max(1, Math.round(rgb.rows*0.65));
  const x = Math.max(0,Math.min(rgb.cols-w,Math.round((x1+x2-w)/2)));
  const y = Math.max(0,Math.min(rgb.rows-h,Math.round((y1+y2-h)/2)));
  const crop = rgb.roi(new cv.Rect(x,y,w,h));
  try {
    const confirmed = [];
    for (const item of infer(model,crop)) {
      if (item.label !== "person" || item.score < 0.50) continue;
      const [a,b,c,d] = item.box;
      const box = [a+x,b+y,c+x,d+y];
      if (uncertain.some(full => overlap(full.box,box) >= 0.4) &&
          !candidates.some(full => full.label==="person" && full.score>=minimumScore && overlap(full.box,box)>=0.4) &&
          !confirmed.some(other => overlap(other.box,box)>=0.4)) {
        confirmed.push({...item,box,method:"crop_confirmed"});
      }
    }
    return confirmed;
  } finally { crop.delete(); }
}

export async function detectStreetObjects(bytes) {
  loading ??= loadModel().catch(error => { loading = undefined; throw error; });
  const model = await loading;
  const {width,height,data} = jpeg.decode(bytes,{maxResolutionInMP:4});
  const original = cv.matFromArray(height,width,cv.CV_8UC4,data);
  const rgb = new cv.Mat();
  try {
    cv.cvtColor(original,rgb,cv.COLOR_RGBA2RGB);
    const candidates = infer(model,rgb);
    const detections = resolveVehicleDuplicates(candidates.filter(item => item.score >= minimumScore));
    detections.push(...inspectPeople(model,rgb,candidates));
    const counts = {};
    for (const {label,box} of detections) {
      counts[label] = (counts[label] || 0) + 1;
      const [x1,y1,x2,y2] = box;
      const color = label === "person" ? [255,211,64,255] : [90,246,229,255];
      cv.rectangle(original,new cv.Point(x1,y1),new cv.Point(x2,y2),color,1);
      cv.putText(original,label,new cv.Point(x1,Math.max(9,y1-2)),cv.FONT_HERSHEY_SIMPLEX,0.33,color,1);
    }
    const image = Buffer.from(jpeg.encode({width,height,data:original.data},88).data);
    return {image, report:{width,height,model:"OpenCV DNN / YOLOX",minimum_score:minimumScore, counts,
      queue_count:null, queue_status:"not_assessed",
      detections:detections.map(d => ({label:d.label,score:Number(d.score.toFixed(3)),box_xyxy:d.box,method:d.method || "full_frame"})),
      interpretation:"Candidates in one street frame. A second crop can corroborate small pedestrians. Vehicle indicates an ambiguous vehicle subtype. Store entrances, queue membership and total foot traffic require separate evidence."}};
  } finally { rgb.delete(); original.delete(); }
}
