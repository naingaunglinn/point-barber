# payroll

Part 5 of the API: salaries, payroll runs, payslips and receivables (advances and loans).

- Public surface: `index.ts` (`PayrollLock`, `PayrollModule`; the receivable reads
  `ReceivableReads`, `receivableBalance`, `amountDue` and `ReversalCarry` come with `add-receivables`).
- Tables written: see the table-ownership rows of [`docs/engineering/module-map.md`](../../../../../docs/engineering/module-map.md)
  (`employee_receivables` and `employee_receivable_repayments` are the receivables of `add-receivables`).
- Receivables (`receivables/`): `receivable-balance.ts` holds the one definition of the balance and of
  the amount due, in whole MMK as `bigint`. A receivable write takes only the receivable row lock;
  `PayrollReceivableLedger` implements the `ReceivableLedger` port that `cash-closing` declares.
- Salaries and payroll categories (`add-salaries-pay-tab`): `payroll` writes `employee_salaries` and
  `payroll_line_categories`, and the setting `payroll.manual_allocation` only through `SettingsWrites`
  under the advisory key `allocshares:<company_id>` (`AllocationLock.take`). Pay data is private: no
  amount, share or reason is ever logged (task 1.9).
