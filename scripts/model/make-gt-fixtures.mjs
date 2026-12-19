#!/usr/bin/env node
// Sinh 3 ảnh tổng hợp nhỏ (< 50 KB mỗi ảnh) cùng nhãn JSON cho models/gt/ để test pipeline
// eval mà không cần ảnh thật (M4-MODEL-SLOT). Chạy: node scripts/model/make-gt-fixtures.mjs [thư-mục-ra]
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from './png.mjs';

const defaultOut = fileURLToPath(new URL('../../models/gt/', import.meta.url));

function canvas(width, height, color) {
  const data = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 3] = color[0];
    data[i * 3 + 1] = color[1];
    data[i * 3 + 2] = color[2];
  }
  return { width, height, data };
}

function fillRect(image, x1, y1, x2, y2, color) {
  const xa = Math.max(0, Math.floor(x1));
  const ya = Math.max(0, Math.floor(y1));
  const xb = Math.min(image.width, Math.ceil(x2));
  const yb = Math.min(image.height, Math.ceil(y2));
  for (let y = ya; y < yb; y += 1) {
    for (let x = xa; x < xb; x += 1) {
      const off = (y * image.width + x) * 3;
      image.data[off] = color[0];
      image.data[off + 1] = color[1];
      image.data[off + 2] = color[2];
    }
  }
}

function drawVehicle(image, x1, y1, x2, y2, color, outline = [24, 24, 28]) {
  fillRect(image, x1, y1, x2, y2, outline);
  fillRect(image, x1 + 2, y1 + 2, x2 - 2, y2 - 2, color);
}

const round4 = value => Math.round(value * 10000) / 10000;
const normBox = (image, x1, y1, x2, y2) => [
  round4(x1 / image.width),
  round4(y1 / image.height),
  round4(x2 / image.width),
  round4(y2 / image.height),
];

function frameVehiclesDay() {
  const image = canvas(320, 240, [204, 212, 220]);
  fillRect(image, 0, 150, 320, 200, [96, 100, 108]); // mặt đường
  fillRect(image, 0, 222, 320, 240, [70, 126, 82]); // vỉa hè/cỏ
  const car = [40, 120, 120, 180];
  const bike = [170, 130, 205, 190];
  const bus = [230, 80, 305, 190];
  drawVehicle(image, ...car, [196, 48, 44]);
  drawVehicle(image, ...bike, [44, 88, 190]);
  drawVehicle(image, ...bus, [232, 186, 52]);
  return {
    image,
    annotation: {
      image: 'vehicles-day.png',
      width: image.width,
      height: image.height,
      boxes: [
        { label: 'car', box: normBox(image, ...car) },
        { label: 'motorbike', box: normBox(image, ...bike) },
        { label: 'bus', box: normBox(image, ...bus) },
      ],
    },
  };
}

function frameEmptyNight() {
  const image = canvas(256, 192, [14, 20, 28]);
  fillRect(image, 0, 120, 256, 160, [26, 32, 40]); // mặt đường đêm, không có xe
  return {
    image,
    annotation: {
      image: 'empty-night.png',
      width: image.width,
      height: image.height,
      boxes: [],
    },
  };
}

function frameEdgeLetterbox() {
  // Ảnh 300×160 có hai dải đen trên/dưới như ảnh bị letterbox/crop; xe nằm sát biên.
  const image = canvas(300, 160, [176, 188, 196]);
  fillRect(image, 0, 0, 300, 20, [0, 0, 0]);
  fillRect(image, 0, 140, 300, 160, [0, 0, 0]);
  fillRect(image, 0, 95, 300, 125, [104, 108, 116]);
  const edgeCar = [236, 44, 300, 122];
  const edgeBike = [0, 64, 38, 132];
  drawVehicle(image, ...edgeCar, [168, 60, 176]);
  drawVehicle(image, ...edgeBike, [58, 132, 164]);
  return {
    image,
    annotation: {
      image: 'edge-letterbox.png',
      width: image.width,
      height: image.height,
      boxes: [
        { label: 'car', box: normBox(image, ...edgeCar) },
        { label: 'motorbike', box: normBox(image, ...edgeBike) },
      ],
    },
  };
}

export function generateFixtures(outDir) {
  mkdirSync(outDir, { recursive: true });
  const written = [];
  for (const build of [frameVehiclesDay, frameEmptyNight, frameEdgeLetterbox]) {
    const { image, annotation } = build();
    const png = encodePng(image.width, image.height, image.data);
    if (png.length >= 50 * 1024) {
      throw new Error(`Ảnh ${annotation.image} dài ${png.length} byte, vượt 50 KB.`);
    }
    const pngPath = join(outDir, annotation.image);
    const jsonPath = join(outDir, annotation.image.replace(/\.png$/i, '.json'));
    writeFileSync(pngPath, png);
    writeFileSync(jsonPath, `${JSON.stringify(annotation, null, 2)}\n`, 'utf8');
    written.push({ file: annotation.image, bytes: statSync(pngPath).size, boxes: annotation.boxes.length });
  }
  return written;
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === resolve(fileURLToPath(import.meta.url))) {
  const outDir = process.argv[2] ? resolve(process.argv[2]) : defaultOut;
  const written = generateFixtures(outDir);
  for (const item of written) {
    console.log(`${item.file}: ${item.bytes} byte, ${item.boxes} hộp`);
  }
  console.log(`Đã ghi ${written.length} ảnh tổng hợp vào ${outDir}`);
}
