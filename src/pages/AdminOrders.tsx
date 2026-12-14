import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { Json, Tables } from "@/integrations/supabase/types";
import { toast } from "sonner";
import { format } from "date-fns";
import { formatPrice } from "@/lib/utils";

const statusColors: Record<string, string> = {
  awaiting_payment: "bg-orange-100 text-orange-800",
  pending: "bg-yellow-100 text-yellow-800",
  processing: "bg-blue-100 text-blue-800",
  shipped: "bg-primary/20 text-primary",
  delivered: "bg-green-100 text-green-800",
  cancelled: "bg-destructive/20 text-destructive",
};

const paymentColors: Record<string, string> = {
  pending: "bg-orange-100 text-orange-800",
  paid: "bg-green-100 text-green-800",
  failed: "bg-destructive/20 text-destructive",
  cancelled: "bg-destructive/20 text-destructive",
};

const displayValue = (value: Json | undefined): string => {
  if (value === null || value === undefined || value === "") return "Not provided";
  return typeof value === "object" ? JSON.stringify(value, null, 2) : String(value);
};

const Detail = ({ label, value }: { label: string; value: string }) => (
  <div className="space-y-1 min-w-0">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="text-sm whitespace-pre-wrap break-words">{value}</dd>
  </div>
);

const OrderDetails = ({ order }: { order: Tables<"orders"> }) => (
  <Dialog>
    <DialogTrigger asChild>
      <Button variant="outline" size="sm" aria-label={`View details for order ${order.id}`}>View details</Button>
    </DialogTrigger>
    <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto font-body">
      <DialogHeader>
        <DialogTitle className="font-display text-2xl">Order details</DialogTitle>
        <DialogDescription className="break-all">Order {order.id}</DialogDescription>
      </DialogHeader>
      <section className="space-y-3">
        <h2 className="font-display text-xl">Customer & delivery</h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          <Detail label="Customer name" value={order.customer_name} />
          <Detail label="Email" value={order.customer_email} />
          <Detail label="Phone" value={displayValue(order.customer_phone)} />
          <Detail label="Shipping address" value={order.shipping_address} />
        </dl>
      </section>
      <section className="space-y-3 border-t border-border pt-4">
        <h2 className="font-display text-xl">Ordered items</h2>
        {Array.isArray(order.items) && order.items.length > 0 ? order.items.map((item, index) => (
          <div key={index} className="rounded border border-border p-4 space-y-3">
            <h3 className="font-semibold text-sm">Item {index + 1}</h3>
            {item && typeof item === "object" && !Array.isArray(item) ? (
              <dl className="grid gap-3 sm:grid-cols-2">
                {Object.entries(item).map(([key, value]) => (
                  <Detail key={key} label={key === "price" ? "Unit price" : key.replace(/_/g, " ").replace(/^./, (letter) => letter.toUpperCase())}
                    value={key === "price" && typeof value === "number" ? formatPrice(value) : displayValue(value)} />
                ))}
              </dl>
            ) : <p className="text-sm whitespace-pre-wrap break-words">{displayValue(item)}</p>}
          </div>
        )) : <p className="text-sm whitespace-pre-wrap break-words">{Array.isArray(order.items) ? "No item details recorded" : displayValue(order.items)}</p>}
      </section>
      <section className="space-y-3 border-t border-border pt-4">
        <h2 className="font-display text-xl">Payment & order information</h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          <Detail label="Order total (including shipping)" value={formatPrice(order.total)} />
          <Detail label="Discount amount" value={formatPrice(order.discount_amount ?? 0)} />
          <Detail label="Discount code" value={displayValue(order.discount_code)} />
          <Detail label="Payment provider" value={displayValue(order.payment_provider)} />
          <Detail label="Payment reference" value={displayValue(order.payment_reference)} />
          <Detail label="Payment status" value={order.payment_status.replace(/_/g, " ")} />
          <Detail label="Order status" value={order.status.replace(/_/g, " ")} />
          <Detail label="Created" value={format(new Date(order.created_at), "MMM d, yyyy HH:mm:ss")} />
          <Detail label="Last updated" value={format(new Date(order.updated_at), "MMM d, yyyy HH:mm:ss")} />
        </dl>
      </section>
    </DialogContent>
  </Dialog>
);

const AdminOrders = () => {
  const queryClient = useQueryClient();

  const { data: orders, isLoading } = useQuery({
    queryKey: ["admin-orders"],
    queryFn: async () => {
      const { data } = await supabase.from("orders").select("*").order("created_at", { ascending: false });
      return data || [];
    },
  });

  const updateStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { error } = await supabase.from("orders").update({ status }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      toast.success("Order updated");
    },
  });

  const checkPayfast = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("payfast-reconcile", { body: { apply: true } });
      if (error) throw error;
      return data as { updated?: number; pending?: number };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      const updated = data?.updated ?? 0;
      toast.success(updated > 0
        ? `${updated} order${updated === 1 ? "" : "s"} confirmed as paid by Payfast`
        : "Payfast shows no payment for the orders still awaiting payment");
    },
    onError: () => toast.error("Could not check payments with Payfast"),
  });

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="font-display text-2xl">Orders</h1>
        <Button variant="outline" size="sm" className="font-body" disabled={checkPayfast.isPending} onClick={() => checkPayfast.mutate()}>
          {checkPayfast.isPending ? "Checking Payfast..." : "Check payments with Payfast"}
        </Button>
      </div>

      <div className="bg-card rounded border border-border overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="font-body text-xs tracking-wider uppercase">Order</TableHead>
              <TableHead className="font-body text-xs tracking-wider uppercase">Customer</TableHead>
              <TableHead className="font-body text-xs tracking-wider uppercase">Total</TableHead>
              <TableHead className="font-body text-xs tracking-wider uppercase">Payment</TableHead>
              <TableHead className="font-body text-xs tracking-wider uppercase">Status</TableHead>
              <TableHead className="font-body text-xs tracking-wider uppercase">Date</TableHead>
              <TableHead className="font-body text-xs tracking-wider uppercase">Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={7} className="text-center font-body text-muted-foreground py-8">Loading...</TableCell></TableRow>
            ) : orders?.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center font-body text-muted-foreground py-8">No orders yet</TableCell></TableRow>
            ) : orders?.map((order) => (
              <TableRow key={order.id}>
                <TableCell className="font-body text-xs text-muted-foreground">{order.id.slice(0, 8)}...</TableCell>
                <TableCell>
                  <div>
                    <p className="font-body text-sm">{order.customer_name}</p>
                    <p className="font-body text-xs text-muted-foreground">{order.customer_email}</p>
                  </div>
                </TableCell>
                <TableCell className="font-body text-sm font-semibold">{formatPrice(order.total)}</TableCell>
                <TableCell>
                  <Badge className={`capitalize font-body text-xs ${paymentColors[order.payment_status] || "bg-muted text-muted-foreground"}`}>
                    {order.payment_status === "paid" ? "Paid" : order.payment_status === "pending" ? "Awaiting Payment" : order.payment_status}
                  </Badge>
                </TableCell>
                <TableCell>
                  {order.payment_status === "paid" ? (
                    <Select value={order.status} onValueChange={(v) => updateStatus.mutate({ id: order.id, status: v })}>
                      <SelectTrigger className="w-32">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {["processing", "shipped", "delivered", "cancelled"].map((s) => (
                          <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Badge className={`capitalize font-body text-xs ${statusColors[order.status] || "bg-muted text-muted-foreground"}`}>
                      {order.status === "awaiting_payment" ? "Awaiting Payment" : order.status}
                    </Badge>
                  )}
                </TableCell>
                <TableCell className="font-body text-xs text-muted-foreground">
                  {format(new Date(order.created_at), "MMM d, yyyy")}
                </TableCell>
                <TableCell><OrderDetails order={order} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};

export default AdminOrders;
