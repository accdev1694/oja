import { useState, useEffect, useRef } from "react";
import { useQuery, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";

interface UseItemPriceEstimationOptions {
  itemName: string;
  /** The shop the list is for, so the estimate is priced there */
  storeName?: string;
  itemVariants: unknown[] | undefined;
  setNewItemPrice: (price: string) => void;
}

export function useItemPriceEstimation({
  itemName,
  storeName,
  itemVariants,
  setNewItemPrice,
}: UseItemPriceEstimationOptions) {
  const estimateItemPrice = useAction(api.ai.estimateItemPrice);

  const [isEstimatingPrice, setIsEstimatingPrice] = useState(false);
  const userHasTypedPrice = useRef(false);
  const inFlight = useRef<{ name: string; done: Promise<unknown> } | null>(null);

  const trimmedName = itemName.trim();

  const priceEstimate = useQuery(
    api.currentPrices.getEstimate,
    trimmedName.length >= 2 ? { itemName: trimmedName } : "skip"
  );

  useEffect(() => {
    userHasTypedPrice.current = false;
  }, [itemName]);

  useEffect(() => {
    if (priceEstimate && priceEstimate.cheapest && !userHasTypedPrice.current) {
      setNewItemPrice(priceEstimate.cheapest.price.toFixed(2));
    }
  }, [priceEstimate, setNewItemPrice]);

  useEffect(() => {
    if (
      trimmedName.length < 2 ||
      isEstimatingPrice
    ) return;

    if (priceEstimate === undefined || itemVariants === undefined) return;

    if (priceEstimate !== null || (itemVariants && itemVariants.length > 0)) return;

    setIsEstimatingPrice(true);
    const done = estimateItemPrice({
      itemName: trimmedName,
      storeName,
    })
      .catch(console.error)
      .finally(() => {
        inFlight.current = null;
        setIsEstimatingPrice(false);
      });
    inFlight.current = { name: trimmedName.toLowerCase(), done };
  }, [itemName, priceEstimate, itemVariants]); // eslint-disable-line react-hooks/exhaustive-deps

  const markUserTypedPrice = () => {
    userHasTypedPrice.current = true;
  };

  const resetUserTypedPrice = () => {
    userHasTypedPrice.current = false;
  };

  /** The estimate still running for this name, if any */
  const pendingEstimate = (name: string) =>
    inFlight.current?.name === name.trim().toLowerCase() ? inFlight.current.done : undefined;

  return {
    pendingEstimate,
    priceEstimate,
    isEstimatingPrice,
    markUserTypedPrice,
    resetUserTypedPrice,
  };
}
