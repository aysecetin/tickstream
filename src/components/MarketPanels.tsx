"use client";

import type { ReactNode } from "react";
import { useOrderBook } from "@/hooks/useOrderBook";
import { OrderBookPanel } from "./OrderBookPanel";
import { OrderTicket } from "./OrderTicket";

/**
 * Owns the single order book connection and hands it to both the ticket and the ladder.
 * Calling useOrderBook in each would open two sockets for the same data.
 * Children go between the two.
 */
export function MarketPanels({ children }: { children?: ReactNode }) {
  const book = useOrderBook();
  return (
    <>
      <OrderTicket book={book} />
      {children}
      <OrderBookPanel book={book} />
    </>
  );
}
