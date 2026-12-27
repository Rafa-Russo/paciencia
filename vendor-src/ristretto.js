/* Grupo ristretto255 para o baralho secreto da mesa (www/net/deck.js). Só o que ele usa. */
import { ristretto255, ristretto255_hasher } from '@noble/curves/ed25519.js';
export const Point = ristretto255.Point;
export const Fn = ristretto255.Point.Fn;
export const hashToPoint = b => ristretto255_hasher.hashToCurve(b);
