import { Handle, Position, NodeProps } from '@xyflow/react';
import { WorkflowNodeData } from '../../store/workflowStore';
import { NodeType } from '@ai-orchestration/shared';
import { cn } from '../../lib/utils';
import { Bot, GitBranch, CheckSquare, Clock, Wrench } from 'lucide-react';

export function CustomWorkflowNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as WorkflowNodeData;

  const getIcon = () => {
    switch (nodeData.type) {
      case NodeType.LLM_TASK:
        return <Bot className="w-5 h-5 text-primary" />;
      case NodeType.AGENT_TASK:
        return <Bot className="w-5 h-5 text-primary" />;
      case NodeType.HTTP_TOOL:
        return <Wrench className="w-5 h-5 text-primary" />;
      case NodeType.CONDITIONAL:
        return <GitBranch className="w-5 h-5 text-primary" />;
      case NodeType.APPROVAL:
        return <CheckSquare className="w-5 h-5 text-primary" />;
      default:
        return null;
    }
  };

  const getStatusColor = () => {
    switch (nodeData.status) {
      case 'running':
        return 'border-primary bg-accent';
      case 'success':
        return 'border-primary bg-card';
      case 'failed':
        return 'border-destructive bg-card';
      case 'awaiting_approval':
        return 'border-primary bg-accent';
      case 'skipped':
        return 'border-border bg-muted opacity-70';
      default:
        return 'border-border bg-card';
    }
  };

  return (
    <div
      className={cn(
        "relative rounded-md border-2 p-3 shadow-sm min-w-[150px] flex items-center gap-3 transition-colors",
        selected ? 'border-primary ring-2 ring-primary ring-opacity-50' : '',
        getStatusColor()
      )}
    >
      {/* Target handle (input) */}
      <Handle
        type="target"
        position={Position.Top}
        className="w-3 h-3 border-2 border-primary bg-background"
      />

      <div className="flex items-center justify-center bg-muted p-2 rounded-md">
        {getIcon()}
      </div>

      <div className="flex flex-col">
        <span className="text-sm font-medium text-foreground">{nodeData.label}</span>
        {nodeData.status && (
          <span className={cn(
            "text-xs capitalize mt-1 flex items-center gap-1",
            nodeData.status === 'running' && 'text-primary',
            nodeData.status === 'success' && 'text-primary',
            nodeData.status === 'failed' && 'text-destructive',
            nodeData.status === 'awaiting_approval' && 'text-primary',
            nodeData.status === 'skipped' && 'text-muted-foreground',
            nodeData.status === 'pending' && 'text-muted-foreground'
          )}>
            {nodeData.status === 'running' && <Clock className="w-3 h-3 animate-spin" />}
            {nodeData.status}
          </span>
        )}
      </div>

      {/* Source handle (output) */}
      <Handle
        type="source"
        position={Position.Bottom}
        className="w-3 h-3 border-2 border-primary bg-background"
      />
    </div>
  );
}
