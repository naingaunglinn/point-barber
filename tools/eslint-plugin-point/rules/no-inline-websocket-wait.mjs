// point/no-inline-websocket-wait (Tier 0 · add-realtime-gateway e2e): a spec that waits for the page's realtime socket
// before it triggers an event writes `socketOpened(page)` (e2e/helpers/socket.ts), never `page.waitForEvent('websocket')` in
// place. A bare `websocket` wait also matches the socket of any other origin or path, and a spec that races it (#362) passes
// without the gateway being connected. Only the helper itself may call it.
export default {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Wait for the realtime socket with socketOpened(), not waitForEvent('websocket')",
    },
    schema: [],
    messages: {
      inline:
        "`waitForEvent('websocket')` in place — use `socketOpened(page)` from e2e/helpers/socket.ts, which waits for the /rt/ socket of the gateway.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const { callee } = node;
        if (callee.type !== 'MemberExpression' || callee.computed) return;
        if (callee.property.type !== 'Identifier' || callee.property.name !== 'waitForEvent')
          return;
        const [first] = node.arguments;
        if (first?.type === 'Literal' && first.value === 'websocket') {
          context.report({ node, messageId: 'inline' });
        }
      },
    };
  },
};
