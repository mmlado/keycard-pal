import {
  describeCall,
  type CallDescription,
} from '../src/utils/callDescription';
import {
  displayInnerCall,
  type DisplayNode,
} from '../src/utils/eip7730/display';

export function now(description: CallDescription | Promise<CallDescription>) {
  if (description instanceof Promise) throw new Error('waited for a slice');
  return description;
}

// Rows as `label: value`, a token as [SYMBOL], warnings and captions under their row,
// blocks indented under their title; an inner call is described as the review describes it.
export function outline(nodes: DisplayNode[], indent = ''): string[] {
  return nodes.flatMap((node): string[] => {
    switch (node.kind) {
      case 'text':
      case 'address': {
        const marks = [
          node.token && `[${node.token.symbol}]`,
          node.kind === 'address' && !node.ens && '(no ENS)',
        ].filter(Boolean);
        return [
          [`${indent}${node.label}: ${node.value}`, ...marks].join(' '),
          ...(node.caption ? [`${indent}  (${node.caption})`] : []),
          ...node.warnings.map(w => `${indent}  ! ${w}`),
        ];
      }
      case 'warning':
        return [`${indent}! ${node.text}`];
      case 'section':
        return [`${indent}# ${node.title}`];
      case 'item':
        return [
          `${indent}${node.title ?? '-'}`,
          ...outline(node.nodes, `${indent}  `),
        ];
      case 'call':
        return outline(
          displayInnerCall(
            node.request,
            now(describeCall(node.request)),
            node.calleeShown,
          ),
          indent,
        );
      case 'token':
        return [`${indent}token ${node.token.symbol}`];
      case 'entry':
        return [
          `${indent}= ${node.display.heading}`,
          ...outline(node.display.nodes, indent),
        ];
      case 'group':
        return [`${indent}group`, ...outline(node.rows, `${indent}  `)];
    }
  });
}
