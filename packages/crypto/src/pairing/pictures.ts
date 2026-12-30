import { type Bytes, canonicalBytes } from "@sharely/protocol";
import { type RandomBytes, sha256 } from "../primitives.ts";

/** Three positions in the list of 256 pictures. */
export type Pictures = readonly [number, number, number];

export const PICTURE_CHOICES = 3;

const take = (bytes: Bytes): Pictures => [bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0];

export const samePictures = (a: Pictures, b: Pictures) =>
  a.every((picture, position) => picture === b[position]);

export async function picturesOf(transcript: Bytes): Promise<Pictures> {
  return take(await sha256(canonicalBytes("pair-pictures", transcript)));
}

/**
 * The right pictures among wrong ones, in random order. No picture appears in two choices, so a
 * glance at one picture is enough and near misses cannot happen.
 */
export function pictureChoices(answer: Pictures, random: RandomBytes): readonly Pictures[] {
  const used = new Set<number>(answer);
  const choices = [answer];
  while (choices.length < PICTURE_CHOICES) {
    const candidate = take(random(3));
    if (new Set(candidate).size < 3 || candidate.some((picture) => used.has(picture))) continue;
    for (const picture of candidate) used.add(picture);
    choices.push(candidate);
  }
  const order = new Map(choices.map((choice) => [choice, random(4).join()]));
  return choices.sort((a, b) => ((order.get(a) ?? "") < (order.get(b) ?? "") ? -1 : 1));
}
