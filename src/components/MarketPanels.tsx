"use client";

import { useOrderBook } from "@/hooks/useOrderBook";
import { OrderBookPanel } from "./OrderBookPanel";
import { OrderTicket } from "./OrderTicket";

/**
 * Owns the single order book connection and hands it to both the ticket and the ladder.
 * Calling useOrderBook in each would open two sockets for the same data.
 */
export function MarketPanels() {
  const book = useOrderBook();
  return (
    <>
      <OrderTicket book={book} />
      <OrderBookPanel book={book} />
    </>
  );
}
