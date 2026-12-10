import { EthSignRequest } from '@keystonehq/bc-ur-registry-eth';
import { UR, UREncoder } from '@ngraveio/bc-ur';

import type {
  EthSignRequest as EthSignRequestType,
  ScanResult,
} from '../types';
import { parseBtcSignRequest } from './btcMessage';
import {
  BtcPsbtRefusedError,
  inspectBtcPsbt,
  parseCryptoPsbtRequest,
} from './btcPsbt';

function parseEthSignRequest(cbor: Buffer): EthSignRequestType {
  const parsed = EthSignRequest.fromCBOR(cbor);

  const signDataBuf = parsed.getSignData();
  const requestIdBuf = parsed.getRequestId() as Buffer | undefined;
  const address = (parsed as any).getSignRequestAddress?.() as
    | Buffer
    | undefined;
  const signData = Buffer.isBuffer(signDataBuf)
    ? signDataBuf.toString('hex')
    : String(signDataBuf);
  const dataType = parsed.getDataType() ?? 1;

  return {
    signData,
    dataType,
    requestId: requestIdBuf
      ? Buffer.isBuffer(requestIdBuf)
        ? requestIdBuf.toString('hex')
        : String(requestIdBuf)
      : undefined,
    chainId: parsed.getChainId(),
    derivationPath: `m/${parsed.getDerivationPath() as string}`,
    address: address
      ? Buffer.isBuffer(address)
        ? '0x' + address.toString('hex')
        : String(address)
      : undefined,
    origin: parsed.getOrigin(),
  };
}

export function encodeToUR(type: string, cbor: Buffer): string {
  return new UREncoder(
    new UR(cbor, type),
    Math.max(cbor.length, 100),
  ).nextPart();
}

function readEthSignRequest(cbor: Buffer): ScanResult {
  try {
    return { kind: 'eth-sign-request', request: parseEthSignRequest(cbor) };
  } catch (e: any) {
    return {
      kind: 'error',
      message: `Failed to parse sign request: ${e.message}`,
    };
  }
}

function readCryptoPsbt(cbor: Buffer): ScanResult {
  try {
    const request = parseCryptoPsbtRequest(cbor);
    // Inspected once: the review and the signing flow take this summary.
    return {
      kind: 'crypto-psbt',
      request,
      summary: inspectBtcPsbt(request.psbtHex),
    };
  } catch (e: any) {
    return {
      kind: 'error',
      message:
        e instanceof BtcPsbtRefusedError
          ? e.message
          : `Failed to parse PSBT: ${e.message}`,
    };
  }
}

function readBtcSignRequest(cbor: Buffer): ScanResult {
  try {
    return { kind: 'btc-sign-request', request: parseBtcSignRequest(cbor) };
  } catch (e: any) {
    return {
      kind: 'error',
      message: `Failed to parse BTC sign request: ${e.message}`,
    };
  }
}

const INBOUND_READERS = new Map<string, (cbor: Buffer) => ScanResult>([
  ['eth-sign-request', readEthSignRequest],
  ['crypto-psbt', readCryptoPsbt],
  ['btc-sign-request', readBtcSignRequest],
]);

/** The link filter in the app manifest lists the same types. */
export const INBOUND_UR_TYPES = [...INBOUND_READERS.keys()];

export const INVALID_UR_MESSAGE = 'The code is not a valid UR.';

export function handleUR(type: string, cbor: Buffer): ScanResult {
  return INBOUND_READERS.get(type)?.(cbor) ?? { kind: 'unsupported', type };
}
