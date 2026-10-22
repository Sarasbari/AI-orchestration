import {
  ReactFlow,
  Controls,
  Background,
  BackgroundVariant,
  Panel,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import { useWorkflowStore } from '../store/workflowStore';
import { CustomWorkflowNode } from './nodes/CustomWorkflowNode';
import { NodeType } from '@ai-orchestration/shared';
import { Bot, GitBranch, CheckSquare, Wrench } from 'lucide-react';

const nodeTypes = {
  customNode: CustomWorkflowNode,
};

interface DagCanvasProps {
  readOnly?: boolean;
}

export function DagCanvas({ readOnly = false }: DagCanvasProps) {
  const { nodes, edges, onNodesChange, onEdgesChange, onConnect, addNode } = useWorkflowStore();

  const handleAddNode = (type: NodeType) => {
    // Drop it roughly in the center
    const position = { x: Math.random() * 200 + 100, y: Math.random() * 200 + 100 };
    addNode(type, position);
  };

  return (
    <div className="w-full h-full bg-background border-[3px] border-foreground rounded-[4px]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={readOnly ? undefined : onNodesChange}
        onEdgesChange={readOnly ? undefined : onEdgesChange}
        onConnect={readOnly ? undefined : onConnect}
        nodeTypes={nodeTypes}
        fitView
        nodesDraggable={!readOnly}
        nodesConnectable={!readOnly}
        elementsSelectable={true}
        className="bg-background"
      >
        <Background variant={BackgroundVariant.Dots} gap={12} size={1} />
        <Controls />
        
        {!readOnly && (
          <Panel position="top-left" className="brutal-card bg-card p-2 flex gap-2">
            <button
              onClick={() => handleAddNode(NodeType.LLM_TASK)}
              className="brutal-btn-sm flex items-center gap-2 px-3 py-1.5 text-sm bg-primary text-primary-foreground"
            >
              <Bot className="w-4 h-4" /> Add LLM
            </button>
            <button onClick={() => handleAddNode(NodeType.AGENT_TASK)} className="brutal-btn-sm flex items-center gap-2 px-3 py-1.5 text-sm bg-primary text-primary-foreground">
              <Bot className="w-4 h-4" /> Add Agent
            </button>
            <button onClick={() => handleAddNode(NodeType.HTTP_TOOL)} className="brutal-btn-sm flex items-center gap-2 px-3 py-1.5 text-sm bg-primary text-primary-foreground">
              <Wrench className="w-4 h-4" /> Add API Tool
            </button>
            <button
              onClick={() => handleAddNode(NodeType.CONDITIONAL)}
              className="brutal-btn-sm flex items-center gap-2 px-3 py-1.5 text-sm bg-primary text-primary-foreground"
            >
              <GitBranch className="w-4 h-4" /> Add Condition
            </button>
            <button
              onClick={() => handleAddNode(NodeType.APPROVAL)}
              className="brutal-btn-sm flex items-center gap-2 px-3 py-1.5 text-sm bg-primary text-primary-foreground"
            >
              <CheckSquare className="w-4 h-4" /> Add Approval
            </button>
          </Panel>
        )}
      </ReactFlow>
    </div>
  );
}
