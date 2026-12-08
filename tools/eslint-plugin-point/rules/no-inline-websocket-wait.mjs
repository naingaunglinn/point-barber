// point/no-inline-websocket-wait (Tier 0): e2e specs await the realtime socket with `socketOpened(page)`
// (e2e/helpers/socket.ts), never `waitForEvent('websocket')` in place — a bare wait also matches other sockets (#362).
export default {
  meta: {
    type: 'problem',
    docs: { description: 'Wait for the realtime socket with socketOpened()' },
    schema: [],
    messages: {
      inline:
        "`waitForEvent('websocket')` in place — use `socketOpened(page)` from e2e/helpers/socket.ts.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const {
          callee,
          arguments: [first],
        } = node;
        if (callee.type !== 'MemberExpression' || callee.property.name !== 'waitForEvent') return;
        if (first?.type === 'Literal' && first.value === 'websocket') {
          context.report({ node, messageId: 'inline' });
        }
      },
    };
  },
};
