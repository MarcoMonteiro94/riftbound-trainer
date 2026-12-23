/**
 * Os passos guardados (#1440) como bytes: empacotados e comprimidos com brotli.
 * Só servidor (`node:zlib`); a compressão roda fora do loop.
 */

import { promisify } from "node:util";
import { brotliCompress, brotliDecompress, constants } from "node:zlib";
import { pack, unpack, type FrozenReplay, type Packed } from "../sim/replay/frozen";

const compress = promisify(brotliCompress);
const decompress = promisify(brotliDecompress);

export async function encodeFrozenReplay(frozen: FrozenReplay): Promise<Buffer> {
  return compress(Buffer.from(JSON.stringify(pack(frozen))), {
    params: {
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
      // 11 (o padrão) leva segundos numa partida longa por poucos KB a menos.
      [constants.BROTLI_PARAM_QUALITY]: 9,
    },
  });
}

export async function decodeFrozenReplay(bytes: Buffer): Promise<FrozenReplay> {
  const packed = JSON.parse((await decompress(bytes)).toString("utf8")) as Packed;
  return unpack(packed) as FrozenReplay;
}
