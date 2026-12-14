import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AdminOrders from "@/pages/AdminOrders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));

it("opens full stored order details without changing the order", () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["admin-orders"], [{
    id: "order-test-123", customer_name: "Test Customer", customer_email: "customer@example.com",
    customer_phone: "0820000000", shipping_address: "12 Test Street\nPort Elizabeth\n6001",
    items: [{ product_id: "product-test", name: "Test Dress", price: 500, quantity: 2, size: "40", color: "Black" }],
    total: 1200, discount_code: "TEST", discount_amount: 0, payment_provider: "payfast",
    payment_reference: "reference-test-123", payment_status: "pending", status: "awaiting_payment",
    created_at: "2026-12-14T11:00:00Z", updated_at: "2026-12-14T11:01:00Z",
  }]);
  render(<QueryClientProvider client={client}><AdminOrders /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "View details for order order-test-123" }));
  const dialog = within(screen.getByRole("dialog"));
  for (const value of ["Test Customer", "customer@example.com", "0820000000", "Test Dress", "product-test", "40", "Black", "payfast", "reference-test-123", "TEST"]) {
    expect(dialog.getByText(value, { exact: true })).toBeVisible();
  }
  expect(dialog.getByText(/12 Test Street/)).toHaveTextContent("Port Elizabeth");
  expect(dialog.getByText("Quantity").nextElementSibling).toHaveTextContent("2");
  expect(dialog.getByText("Unit price").nextElementSibling).toHaveTextContent("500");
  expect(dialog.getByText("Payment status").nextElementSibling).toHaveTextContent("pending");
  expect(dialog.queryByRole("combobox")).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole("button", { name: /^Close$/ }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});