import {
  decodeEventLog,
  getAddress,
  type Address,
  type Hash,
  type Log,
  type PublicClient,
  type TransactionReceipt,
} from 'viem';
import { erc20Abi, uniswapV2PairAbi, uniswapV3PoolAbi, wethAbi } from '../chain/abis.js';
import { getTokenMeta, isQuoteToken } from '../chain/tokens.js';
import { KNOWN_ROUTERS, WETH } from '../config/constants.js';
import type { DecodedSwap, TradeSide } from '../types/index.js';

interface TokenFlow {
  token: Address;
  delta: bigint;
}

export async function decodeLeaderSwap(params: {
  client: PublicClient;
  leader: Address;
  txHash: Hash;
  receipt: TransactionReceipt;
  txValue: bigint;
  txTo: Address | null;
  timestamp: number;
}): Promise<DecodedSwap | null> {
  const { client, leader, txHash, receipt, txValue, txTo, timestamp } = params;
  if (receipt.status !== 'success') return null;

  const flows = collectTokenFlows(receipt.logs, leader);
  applyNativeFlow(flows, leader, txValue, receipt.logs);

  const spent = [...flows.values()].filter((flow) => flow.delta < 0n);
  const received = [...flows.values()].filter((flow) => flow.delta > 0n);
  if (spent.length === 0 || received.length === 0) return null;

  const tokenInFlow = pickPrimary(spent, true);
  const tokenOutFlow = pickPrimary(received, false);
  if (!tokenInFlow || !tokenOutFlow) return null;
  if (tokenInFlow.token.toLowerCase() === tokenOutFlow.token.toLowerCase()) return null;

  const [tokenInMeta, tokenOutMeta] = await Promise.all([
    safeMeta(client, tokenInFlow.token),
    safeMeta(client, tokenOutFlow.token),
  ]);
  if (!tokenInMeta || !tokenOutMeta) return null;

  const side = classifySide(tokenInFlow.token, tokenOutFlow.token);
  if (!side) return null;

  const hasSwapEvent = receipt.logs.some((log) => isSwapLog(log));
  const interactedWithRouter = txTo ? KNOWN_ROUTERS.has(txTo.toLowerCase()) : false;
  if (!hasSwapEvent && !interactedWithRouter) {
    // Still accept clear quote<->token transfers; many aggregators hide the router.
    if (!isQuoteToken(tokenInFlow.token) && !isQuoteToken(tokenOutFlow.token)) {
      return null;
    }
  }

  return {
    txHash,
    blockNumber: receipt.blockNumber,
    leader,
    side,
    tokenIn: tokenInFlow.token,
    tokenOut: tokenOutFlow.token,
    amountIn: tokenInFlow.delta < 0n ? -tokenInFlow.delta : tokenInFlow.delta,
    amountOut: tokenOutFlow.delta,
    tokenInDecimals: tokenInMeta.decimals,
    tokenOutDecimals: tokenOutMeta.decimals,
    tokenInSymbol: tokenInMeta.symbol,
    tokenOutSymbol: tokenOutMeta.symbol,
    ...(txTo ? { router: txTo } : {}),
    nativeIn: txValue > 0n && tokenInFlow.token.toLowerCase() === WETH.toLowerCase(),
    nativeOut: tokenOutFlow.token.toLowerCase() === WETH.toLowerCase(),
    timestamp,
  };
}

function collectTokenFlows(logs: Log[], leader: Address): Map<string, TokenFlow> {
  const flows = new Map<string, TokenFlow>();
  const leaderKey = leader.toLowerCase();

  for (const log of logs) {
    try {
      const decoded = decodeEventLog({
        abi: erc20Abi,
        data: log.data,
        topics: log.topics,
      });
      if (decoded.eventName !== 'Transfer') continue;

      const from = decoded.args.from.toLowerCase();
      const to = decoded.args.to.toLowerCase();
      const value = decoded.args.value;
      const token = getAddress(log.address);

      if (from === leaderKey) addDelta(flows, token, -value);
      if (to === leaderKey) addDelta(flows, token, value);
    } catch {
      // Not an ERC-20 transfer.
    }
  }

  return flows;
}

function applyNativeFlow(
  flows: Map<string, TokenFlow>,
  leader: Address,
  txValue: bigint,
  logs: Log[],
): void {
  if (txValue > 0n) {
    addDelta(flows, WETH, -txValue);
  }

  const leaderKey = leader.toLowerCase();
  for (const log of logs) {
    if (log.address.toLowerCase() !== WETH.toLowerCase()) continue;
    try {
      const decoded = decodeEventLog({
        abi: wethAbi,
        data: log.data,
        topics: log.topics,
      });
      if (decoded.eventName === 'Withdrawal' && decoded.args.src.toLowerCase() === leaderKey) {
        addDelta(flows, WETH, decoded.args.wad);
      }
    } catch {
      // Ignore unrelated WETH logs.
    }
  }
}

function addDelta(flows: Map<string, TokenFlow>, token: Address, delta: bigint): void {
  const key = token.toLowerCase();
  const current = flows.get(key) ?? { token: getAddress(token), delta: 0n };
  current.delta += delta;
  flows.set(key, current);
}

function pickPrimary(flows: TokenFlow[], outgoing: boolean): TokenFlow | null {
  const quote = flows.find(
    (flow) => isQuoteToken(flow.token) || flow.token.toLowerCase() === WETH.toLowerCase(),
  );
  if (quote) return quote;
  return flows.sort((a, b) => {
    const left = outgoing ? -a.delta : a.delta;
    const right = outgoing ? -b.delta : b.delta;
    return left > right ? -1 : 1;
  })[0] ?? null;
}

function classifySide(tokenIn: Address, tokenOut: Address): TradeSide | null {
  const inQuote = isQuoteToken(tokenIn);
  const outQuote = isQuoteToken(tokenOut);
  if (inQuote && !outQuote) return 'buy';
  if (!inQuote && outQuote) return 'sell';
  return null;
}

function isSwapLog(log: Log): boolean {
  try {
    decodeEventLog({ abi: uniswapV2PairAbi, data: log.data, topics: log.topics });
    return true;
  } catch {
    try {
      decodeEventLog({ abi: uniswapV3PoolAbi, data: log.data, topics: log.topics });
      return true;
    } catch {
      return false;
    }
  }
}

async function safeMeta(client: PublicClient, token: Address) {
  try {
    return await getTokenMeta(client, token);
  } catch {
    return null;
  }
}

export function quoteNotionalWei(swap: DecodedSwap): bigint {
  if (swap.side === 'buy') {
    if (swap.tokenIn.toLowerCase() === WETH.toLowerCase()) return swap.amountIn;
    return 0n;
  }
  if (swap.tokenOut.toLowerCase() === WETH.toLowerCase()) return swap.amountOut;
  return 0n;
}
