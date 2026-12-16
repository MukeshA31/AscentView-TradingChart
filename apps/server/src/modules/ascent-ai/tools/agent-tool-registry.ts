import crypto from 'crypto';
import { OllamaToolDefinition } from '../../ai/providers/ollama.types';
import { AgentToolCallAudit, AgentToolDefinition, AscentAgentType, OperatingMode, ToolContext } from '../ascent-ai.types';
import { AGENT_PROFILES, isToolPermittedInMode } from '../agent-registry.service';
import { AscentAiPersistence } from '../agent-persistence.service';
import { MARKET_AND_ANALYSIS_TOOLS } from './market-analysis.tools';
import { STRATEGY_RISK_AND_LEARNING_TOOLS } from './strategy-risk-learning.tools';

const ALL_TOOLS: AgentToolDefinition[] = [...MARKET_AND_ANALYSIS_TOOLS, ...STRATEGY_RISK_AND_LEARNING_TOOLS];
const TOOL_MAP = new Map<string, AgentToolDefinition>(ALL_TOOLS.map(t => [t.name, t]));

export function listRegisteredTools(): AgentToolDefinition[] {
  return ALL_TOOLS;
}

export function getOllamaToolsForAgent(agentType: AscentAgentType): OllamaToolDefinition[] {
  const allow = new Set(AGENT_PROFILES[agentType]?.allowedTools ?? []);
  return ALL_TOOLS.filter(t => allow.has(t.name)).map(t => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters
    }
  }));
}

export function validateToolArgs(tool: AgentToolDefinition, args: Record<string, unknown>): string | null {
  for (const reqKey of tool.parameters.required ?? []) {
    if (args[reqKey] === undefined || args[reqKey] === null || args[reqKey] === '') {
      return `Missing required argument "${reqKey}" for tool ${tool.name}`;
    }
  }
  for (const [k, schema] of Object.entries(tool.parameters.properties)) {
    const val = args[k];
    if (val === undefined || val === null) continue;
    if (schema.enum && !schema.enum.includes(String(val))) {
      return `Invalid value "${String(val)}" for ${k}; allowed: ${schema.enum.join(', ')}`;
    }
  }
  return null;
}

export async function executeValidatedToolCall(params: {
  toolName: string;
  args: Record<string, unknown>;
  ctx: ToolContext;
  operatingMode: OperatingMode;
  paperEnabled: boolean;
  killSwitchActive: boolean;
  userRole: string;
}): Promise<{ ok: boolean; output: unknown; audit: AgentToolCallAudit }> {
  const started = Date.now();
  const auditBase = {
    id: `tc_${crypto.randomUUID().slice(0, 10)}`,
    taskId: params.ctx.taskId,
    toolName: params.toolName,
    args: params.args,
    createdAt: started
  };

  // 1. Disallow unknown or shell/URL/SQL escape attempts
  const tool = TOOL_MAP.get(params.toolName);
  if (!tool) {
    const msg = `Rejected unknown or disallowed tool "${params.toolName}"`;
    return {
      ok: false,
      output: { error: msg },
      audit: { ...auditBase, resultSummary: msg, status: 'REJECTED', durationMs: Date.now() - started }
    };
  }

  // 2. Enforce agent allowlist
  const profile = AGENT_PROFILES[params.ctx.agentType];
  if (!profile || !profile.allowedTools.includes(tool.name)) {
    const msg = `Tool "${tool.name}" is outside allowlist for agent ${params.ctx.agentType}`;
    AscentAiPersistence.recordAuditLog({
      tenantId: params.ctx.tenantId,
      userId: params.ctx.userId,
      eventType: 'TOOL_ALLOWLIST_REJECTED',
      severity: 'WARNING',
      summary: msg
    });
    return {
      ok: false,
      output: { error: msg },
      audit: { ...auditBase, resultSummary: msg, status: 'REJECTED', durationMs: Date.now() - started }
    };
  }

  // 3. Enforce elevated role & operational safety mode
  if (tool.requiredRole === 'admin' && params.userRole !== 'admin') {
    const msg = `Tool "${tool.name}" requires admin permission`;
    return {
      ok: false,
      output: { error: msg },
      audit: { ...auditBase, resultSummary: msg, status: 'REJECTED', durationMs: Date.now() - started }
    };
  }

  const permCheck = isToolPermittedInMode(
    tool.name,
    tool.mode,
    params.operatingMode,
    params.paperEnabled,
    params.killSwitchActive
  );
  if (!permCheck.allowed) {
    return {
      ok: false,
      output: { error: permCheck.reason },
      audit: { ...auditBase, resultSummary: permCheck.reason!, status: 'REJECTED', durationMs: Date.now() - started }
    };
  }

  // 4. Schema argument check
  const argErr = validateToolArgs(tool, params.args);
  if (argErr) {
    return {
      ok: false,
      output: { error: argErr },
      audit: { ...auditBase, resultSummary: argErr, status: 'REJECTED', durationMs: Date.now() - started }
    };
  }

  // 5. Execute with bounded timeout
  try {
    const result = await Promise.race([
      tool.execute(params.args, params.ctx),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`Tool ${tool.name} timed out after ${tool.timeoutMs}ms`)), tool.timeoutMs)
      )
    ]);
    const serialized = JSON.stringify(result ?? {});
    return {
      ok: true,
      output: result,
      audit: {
        ...auditBase,
        resultSummary: serialized.slice(0, 260),
        status: 'OK',
        durationMs: Date.now() - started
      }
    };
  } catch (err: any) {
    const errMsg = err?.message ?? 'Tool execution failed';
    return {
      ok: false,
      output: { error: errMsg },
      audit: { ...auditBase, resultSummary: errMsg, status: 'ERROR', durationMs: Date.now() - started }
    };
  }
}
