import {
  formatOrderStatusLabel,
  getOrderStatusBadgeVariant,
} from '@/lib/schema/orders'
import type { OrderStatus } from '@/lib/schema/domain'
import { Badge } from '@/components/ui/badge'

export interface OrderStatusBadgeProps {
  status: OrderStatus
}

/** Semantic status badge covering all 13 PRD Section 5 order lifecycle states. */
export function OrderStatusBadge({ status }: OrderStatusBadgeProps) {
  return (
    <Badge variant={getOrderStatusBadgeVariant(status)}>
      {formatOrderStatusLabel(status)}
    </Badge>
  )
}
