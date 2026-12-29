import {
  encodeFunctionData,
  maxUint256,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';
import {
  quoterV2Abi,
  swapRouter02Abi,
  uniswapV2RouterAbi,
  uniswapV3FactoryAbi,
} from '../chain/abis.js';
import { FACTORIES, QUOTER_V2, ROUTERS, UNISWAP_V3_FEES, WETH } from '../config/constants.js';
import { minOutAfterSlippage } from '../utils/amounts.js';

export interface QuoteResult {
  venue: 'uniswap-v3' | 'uniswap-v2';
  amountOut: bigint;
  fee?: number;
  router: Address;
}

export async function quoteBestRoute(params: {
  client: PublicClient;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
}): Promise<QuoteResult | null> {
  const v3 = await quoteUniswapV3(params);
  const v2 = await quoteUniswapV2(params);

  if (v3 && v2) return v3.amountOut >= v2.amountOut ? v3 : v2;
  return v3 ?? v2;
}

async function quoteUniswapV3(params: {
  client: PublicClient;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
}): Promise<QuoteResult | null> {
  let best: QuoteResult | null = null;

  for (const fee of UNISWAP_V3_FEES) {
    try {
      const pool = await params.client.readContract({
        address: FACTORIES.uniswapV3,
        abi: uniswapV3FactoryAbi,
        functionName: 'getPool',
        args: [params.tokenIn, params.tokenOut, fee],
      });
      if (!pool || pool === zeroAddress) continue;

      const quoted = await params.client.simulateContract({
        address: QUOTER_V2,
        abi: quoterV2Abi,
        functionName: 'quoteExactInputSingle',
        args: [
          {
            tokenIn: params.tokenIn,
            tokenOut: params.tokenOut,
            amountIn: params.amountIn,
            fee,
            sqrtPriceLimitX96: 0n,
          },
        ],
      });

      const amountOut = quoted.result[0];
      if (!best || amountOut > best.amountOut) {
        best = {
          venue: 'uniswap-v3',
          amountOut,
          fee,
          router: ROUTERS.uniswapV3,
        };
      }
    } catch {
      // Pool missing or quote reverted.
    }
  }

  return best;
}

async function quoteUniswapV2(params: {
  client: PublicClient;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
}): Promise<QuoteResult | null> {
  try {
    const amounts = await params.client.readContract({
      address: ROUTERS.uniswapV2,
      abi: uniswapV2RouterAbi,
      functionName: 'getAmountsOut',
      args: [params.amountIn, [params.tokenIn, params.tokenOut]],
    });
    const amountOut = amounts[1];
    if (!amountOut || amountOut <= 0n) return null;
    return { venue: 'uniswap-v2', amountOut, router: ROUTERS.uniswapV2 };
  } catch {
    return null;
  }
}

export function buildSwapCalldata(params: {
  quote: QuoteResult;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  slippageBps: number;
  recipient: Address;
  nativeIn: boolean;
  nativeOut: boolean;
}): { to: Address; data: Hex; value: bigint; minAmountOut: bigint } {
  const minAmountOut = minOutAfterSlippage(params.quote.amountOut, params.slippageBps);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 120);

  if (params.quote.venue === 'uniswap-v2') {
    if (params.nativeIn) {
      return {
        to: ROUTERS.uniswapV2,
        value: params.amountIn,
        minAmountOut,
        data: encodeFunctionData({
          abi: uniswapV2RouterAbi,
          functionName: 'swapExactETHForTokensSupportingFeeOnTransferTokens',
          args: [minAmountOut, [WETH, params.tokenOut], params.recipient, deadline],
        }),
      };
    }

    return {
      to: ROUTERS.uniswapV2,
      value: 0n,
      minAmountOut,
      data: encodeFunctionData({
        abi: uniswapV2RouterAbi,
        functionName: 'swapExactTokensForETHSupportingFeeOnTransferTokens',
        args: [params.amountIn, minAmountOut, [params.tokenIn, WETH], params.recipient, deadline],
      }),
    };
  }

  const fee = params.quote.fee ?? 3000;
  const swapData = encodeFunctionData({
    abi: swapRouter02Abi,
    functionName: 'exactInputSingle',
    args: [
      {
        tokenIn: params.nativeIn ? WETH : params.tokenIn,
        tokenOut: params.nativeOut ? WETH : params.tokenOut,
        fee,
        recipient: params.nativeOut ? ROUTERS.uniswapV3 : params.recipient,
        amountIn: params.amountIn,
        amountOutMinimum: minAmountOut,
        sqrtPriceLimitX96: 0n,
      },
    ],
  });

  if (params.nativeOut) {
    const unwrap = encodeFunctionData({
      abi: swapRouter02Abi,
      functionName: 'unwrapWETH9',
      args: [minAmountOut, params.recipient],
    });
    return {
      to: ROUTERS.uniswapV3,
      value: params.nativeIn ? params.amountIn : 0n,
      minAmountOut,
      data: encodeFunctionData({
        abi: swapRouter02Abi,
        functionName: 'multicall',
        args: [[swapData, unwrap]],
      }),
    };
  }

  return {
    to: ROUTERS.uniswapV3,
    value: params.nativeIn ? params.amountIn : 0n,
    minAmountOut,
    data: swapData,
  };
}

export const MAX_APPROVAL = maxUint256;
