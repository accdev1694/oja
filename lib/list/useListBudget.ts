/** The budget a new list starts with: this week's grocery money when there are pockets. */

import { useQuery } from "convex/react";
import { useToday } from "@/components/money/useToday";
import { api } from "@/convex/_generated/api";

const USUAL_BUDGET = 50;

export function useListBudget(): number {
  const week = useQuery(api.money.shop.groceryWeek, { today: useToday() });
  const pounds = week ? Math.floor(week.leftPence / 100) : 0;
  // A spent week says nothing useful about the next shop
  return pounds >= 1 ? pounds : USUAL_BUDGET;
}
