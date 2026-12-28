/** Finds the QR code on a printed sheet from the scale, with the camera or in a photo. Pictures stay in the browser. */
import { useClub } from '@libreclub/base/app/root';
import { Alert, Button, Card, FileButton, Group, Stack, Text } from '@mantine/core';
import { decodeQR, type DecodeOpts } from 'qr/decode.js';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { readSheet, type Sheet } from '../server/inbody';
import { unbroken } from '@libreclub/base/app/words';
import { readDate } from './progress';
import classes from './scan.module.css';

/** `longest` is how many pixels to keep of the longer side. */
function findCode(
  canvas: HTMLCanvasElement,
  picture: CanvasImageSource,
  [width, height]: [number, number],
  longest: number,
  effort?: DecodeOpts,
) {
  const scale = Math.min(1, longest / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  try {
    return decodeQR(context.getImageData(0, 0, canvas.width, canvas.height), effort);
  } catch {
    // It throws when there's no code to see.
    return null;
  }
}

/** Phones take photos too large for some browsers' canvases, and one size can work where another doesn't. */
async function findInPhoto(file: File) {
  const photo = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    for (const longest of [2400, 3800, 1500]) {
      const all = { effort: Infinity, timeLimit: 2000 };
      const text = findCode(canvas, photo, [photo.width, photo.height], longest, all);
      if (text) return text;
    }
    return null;
  } finally {
    photo.close();
  }
}

export function SheetScanner({ onRead, onCancel }: { onRead: (sheet: Sheet) => void; onCancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<'starting' | 'on' | 'blocked' | 'none'>('starting');
  const [problem, setProblem] = useState<string>();
  const [looking, setLooking] = useState(false);

  /** Answers whether that was it. */
  const take = (text: string) => {
    const { sheet, problem } = readSheet(text);
    if (sheet) onRead(sheet);
    else setProblem(problem);
    return Boolean(sheet);
  };
  // Seeing another code for a moment isn't worth a message that stays.
  const forget = useRef<ReturnType<typeof setTimeout>>(undefined);
  const takeFromCamera = useEffectEvent((text: string) => {
    clearTimeout(forget.current);
    const found = take(text);
    if (!found) forget.current = setTimeout(() => setProblem(undefined), 3000);
    return found;
  });

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const canvas = document.createElement('canvas');
    const stop = () => stream?.getTracks().forEach(track => track.stop());
    const look = () => {
      const view = video.current;
      if (stopped || !view) return;
      const text = view.videoWidth ? findCode(canvas, view, [view.videoWidth, view.videoHeight], 1920) : null;
      if (text && takeFromCamera(text)) return;
      timer = setTimeout(look, 100);
    };
    const start = async () => {
      try {
        // The code is dense, so it takes a sharp picture. Browsers only offer the camera over HTTPS.
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (stopped || !video.current) {
          stop();
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        setCamera('on');
        look();
      } catch (error) {
        if (stopped) return;
        setCamera(error instanceof DOMException && error.name === 'NotAllowedError' ? 'blocked' : 'none');
      }
    };
    void start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(forget.current);
      stop();
    };
  }, []);

  const choose = async (file: File | null) => {
    if (!file) return;
    clearTimeout(forget.current);
    setProblem(undefined);
    setLooking(true);
    const text = await findInPhoto(file).catch(() => null);
    setLooking(false);
    if (text) take(text);
    else setProblem('We couldn’t find a QR code in that photo. Take a closer one, straight on and in good light.');
  };

  const noCamera = camera === 'blocked' || camera === 'none';
  return (
    <Card withBorder padding="sm" component="section" aria-label="Scan an InBody sheet" w="100%">
      <Stack gap="sm" align="flex-start">
        <Text>
          {camera === 'starting' &&
            'Starting the camera. Allow it if your browser asks, or choose a photo of the sheet.'}
          {camera === 'on' &&
            'Point your camera at the QR code on the right side of the sheet, as close as you can while it stays sharp.'}
          {camera === 'blocked' &&
            'The camera is blocked. Allow it in your browser’s settings, or choose a photo of the sheet.'}
          {camera === 'none' && 'There’s no camera we can use here. Choose a photo of the sheet instead.'}
        </Text>
        {problem && (
          <Alert color="red" role="alert">
            {problem}
          </Alert>
        )}
        {!noCamera && (
          <video ref={video} className={classes.view} muted playsInline aria-label="What the camera sees" />
        )}
        <DemoWarning />
        <Group>
          <FileButton accept="image/*" onChange={file => void choose(file)}>
            {props => (
              <Button {...props} variant={noCamera ? 'filled' : 'light'} loading={looking}>
                Choose a photo
              </Button>
            )}
          </FileButton>
          <Button variant="default" onClick={onCancel}>
            Never mind
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}

/** Everyone looking around a demo shares its sample people. */
export function DemoWarning() {
  const { demo } = useClub();
  if (!demo) return null;
  return (
    <Text size="sm">
      This is a demo. Until it resets tonight, anyone looking around can see what you save, so don’t save real numbers.
    </Text>
  );
}

/** So it's clear whose sheet it was, and from when. `whose` is such as "your" or "Ana Silva’s". */
export function SheetSource({ sheet: { taken, localDate, idEnd }, whose }: { sheet: Sheet; whose: string }) {
  const time = Temporal.PlainTime.from(`${taken.slice(8, 10)}:${taken.slice(10, 12)}`);
  return (
    <div role="status">
      <Text>
        InBody sheet from {unbroken(readDate(localDate))},{' '}
        {unbroken(time.toLocaleString('en-US', { hour: 'numeric', minute: '2-digit' }))}
      </Text>
      {idEnd && (
        <Text>
          ID ending in <strong>{idEnd}</strong>
        </Text>
      )}
      <Text>Make sure this is {whose} sheet, and that the numbers match.</Text>
    </div>
  );
}
