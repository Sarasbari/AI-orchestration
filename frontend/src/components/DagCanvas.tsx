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
    <div className="w-full h-full bg-slate-50/50 rounded-lg border shadow-inner">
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
        className="bg-zinc-50"
      >
        <Background variant={BackgroundVariant.Dots} gap={12} size={1} />
        <Controls />
        
        {!readOnly && (
          <Panel position="top-left" className="bg-card p-2 rounded-md shadow-sm border flex gap-2">
            <button
              onClick={() => handleAddNode(NodeType.LLM_TASK)}
              className="flex items-center gap-2 px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
            >
              <Bot className="w-4 h-4" /> Add LLM
            </button>
            <button onClick={() => handleAddNode(NodeType.AGENT_TASK)} className="flex items-center gap-2 px-3 py-1.5 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700">
              <Bot className="w-4 h-4" /> Add Agent
            </button>
            <button onClick={() => handleAddNode(NodeType.HTTP_TOOL)} className="flex items-center gap-2 px-3 py-1.5 text-sm bg-teal-600 text-white rounded-md hover:bg-teal-700">
              <Wrench className="w-4 h-4" /> Add API Tool
            </button>
            <button
              onClick={() => handleAddNode(NodeType.CONDITIONAL)}
              className="flex items-center gap-2 px-3 py-1.5 text-sm bg-purple-600 text-white rounded-md hover:bg-purple-700"
            >
              <GitBranch className="w-4 h-4" /> Add Condition
            </button>
            <button
              onClick={() => handleAddNode(NodeType.APPROVAL)}
              className="flex items-center gap-2 px-3 py-1.5 text-sm bg-orange-500 text-white rounded-md hover:bg-orange-600"
            >
              <CheckSquare className="w-4 h-4" /> Add Approval
            </button>
          </Panel>
        )}
      </ReactFlow>
    </div>
  );
}
