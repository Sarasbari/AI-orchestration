import { create } from 'zustand';
import { 
  Connection, 
  Edge, 
  EdgeChange, 
  Node, 
  NodeChange,
  addEdge,
  OnNodesChange,
  OnEdgesChange,
  OnConnect,
  applyNodeChanges,
  applyEdgeChanges
} from '@xyflow/react';
import { v4 as uuidv4 } from 'uuid';
import { NodeType, NodeConfig, LLMProvider, NodeStatus, ConditionExpression } from '@ai-orchestration/shared';

// Define the custom node data structure
export interface WorkflowNodeData extends Record<string, unknown> {
  label: string;
  type: NodeType;
  config: NodeConfig;
  status?: NodeStatus;
  output?: Record<string, unknown>;
  error?: string | null;
}

export type WorkflowNode = Node & {
  data: WorkflowNodeData;
};

interface WorkflowState {
  nodes: Node[];
  edges: Edge[];
  onNodesChange: OnNodesChange<Node>;
  onEdgesChange: OnEdgesChange;
  onConnect: OnConnect;
  addNode: (type: NodeType, position: { x: number; y: number }) => void;
  updateNodeConfig: (nodeId: string, config: NodeConfig) => void;
  updateNodeLabel: (nodeId: string, label: string) => void;
  removeNode: (nodeId: string) => void;
  updateEdgeCondition: (edgeId: string, condition?: ConditionExpression) => void;
  updateNodeStatus: (nodeId: string, status: WorkflowNodeData['status'], error?: string | null) => void;
  updateNodeOutput: (nodeId: string, output: Record<string, unknown>) => void;
  setNodes: (nodes: Node[]) => void;
  setEdges: (edges: Edge[]) => void;
  reset: () => void;
}

const initialNodes: Node[] = [];
const initialEdges: Edge[] = [];

export const useWorkflowStore = create<WorkflowState>((set, get) => ({
  nodes: initialNodes,
  edges: initialEdges,

  onNodesChange: (changes: NodeChange<Node>[]) => {
    set({
      nodes: applyNodeChanges(changes, get().nodes) as WorkflowNode[],
    });
  },

  onEdgesChange: (changes: EdgeChange[]) => {
    set({
      edges: applyEdgeChanges(changes, get().edges),
    });
  },

  onConnect: (connection: Connection) => {
    set({
      edges: addEdge(connection, get().edges),
    });
  },

  addNode: (type: NodeType, position: { x: number; y: number }) => {
    // Generate default config based on type
    let defaultConfig: NodeConfig = {} as NodeConfig;
    let label = '';
    
    if (type === NodeType.LLM_TASK) {
      defaultConfig = {
        provider: LLMProvider.GROQ,
        model: 'qwen/qwen3.8-27b',
        promptTemplate: 'Please summarize the following: {{input.text}}',
        temperature: 0.7,
      };
      label = 'LLM Task';
    } else if (type === NodeType.AGENT_TASK) {
      defaultConfig = { provider: LLMProvider.GROQ, model: 'qwen/qwen3.8-27b', promptTemplate: '{{input.text}}', systemPrompt: 'You are a careful operations agent. Use only the approved tools when needed, then provide a clear final answer.', maxSteps: 4, temperature: 0.3, toolIds: [] } as any;
      label = 'Agent Task';
    } else if (type === NodeType.HTTP_TOOL) {
      defaultConfig = { toolId: '', inputTemplate: '{}' } as any;
      label = 'API Tool';
    } else if (type === NodeType.APPROVAL) {
      defaultConfig = {
        message: 'Please review this workflow run.',
        timeoutMinutes: 60,
      };
      label = 'Approval';
    } else if (type === NodeType.CONDITIONAL) {
      defaultConfig = { description: 'Route execution using conditions on outgoing edges.' };
      label = 'Conditional';
    }

    const newNode: WorkflowNode = {
      id: uuidv4(),
      type: 'customNode', // Maps to the custom React Flow node component we'll create
      position,
      data: {
        label,
        type,
        config: defaultConfig,
      },
    };

    set({ nodes: [...get().nodes, newNode] });
  },

  updateNodeConfig: (nodeId: string, config: NodeConfig) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id === nodeId) {
          return {
            ...node,
            data: {
              ...node.data,
              config,
            },
          };
        }
        return node;
      }),
    });
  },

  updateNodeLabel: (nodeId: string, label: string) => set({
    nodes: get().nodes.map(node => node.id === nodeId ? { ...node, data: { ...node.data, label } } : node),
  }),

  removeNode: (nodeId: string) => set({
    nodes: get().nodes.filter(node => node.id !== nodeId),
    edges: get().edges.filter(edge => edge.source !== nodeId && edge.target !== nodeId),
  }),

  updateEdgeCondition: (edgeId: string, condition?: ConditionExpression) => set({
    edges: get().edges.map(edge => edge.id === edgeId ? ({ ...edge, condition } as Edge) : edge),
  }),

  updateNodeStatus: (nodeId: string, status: WorkflowNodeData['status'], error?: string | null) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id === nodeId) {
          return {
            ...node,
            data: {
              ...node.data,
              status,
              ...(error !== undefined ? { error } : {}),
            },
          };
        }
        return node;
      }),
    });
  },

  updateNodeOutput: (nodeId: string, output: Record<string, unknown>) => set({
    nodes: get().nodes.map(node => node.id === nodeId ? { ...node, data: { ...node.data, output } } : node),
  }),

  setNodes: (nodes: Node[]) => set({ nodes }),
  setEdges: (edges: Edge[]) => set({ edges }),
  reset: () => set({ nodes: [], edges: [] }),
}));
