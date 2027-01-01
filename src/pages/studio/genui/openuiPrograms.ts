/**
 * Deterministic OpenUI Lang reference programs (simulation only).
 * Kept in a dependency-free module: GenUiPanel imports these statically,
 * while the OpenUI runtime itself loads lazily with the renderer chunk.
 * Importing them from openuiLibrary.tsx would pull @openuidev/react-lang
 * into the studio route's static bundle budget.
 */

/** Mirrors the schema-v1 hotel reference scenario. */
export const OPENUI_HOTEL_PROGRAM = [
  'root = Stack([heading, results, price, status, approval])',
  'heading = Heading("Available hotels in Kyoto")',
  'results = Text("2 stays match your dates with free cancellation.")',
  'price = Metric("Hotel Sakura — 3 nights", "¥48,600")',
  'status = Status("Free cancellation until 2027-01-10", "ok")',
  'approval = Approval("booking-42", "Confirm booking", "Hold Hotel Sakura for 3 nights at ¥48,600. This simulates the request; nothing is booked.", @ApprovalDecision("booking-42", "approve"), @ApprovalDecision("booking-42", "reject"))',
].join('\n');

/** Deliberately invalid program used by the malformed simulation. */
export const OPENUI_BROKEN_PROGRAM = [
  'root = Stack([evil])',
  'evil = Script("alert(1)")',
].join('\n');
