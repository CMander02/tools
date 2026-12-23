# 测试维护规则

只读与当前问题有关的章节。用户只要求审查时，列出候选用例、理由和可能漏掉的错误，保留文件与 CI 配置。

## 清理旧用例

先确认现在仍承诺哪些行为。比较每条用例的入口、输入、运行环境、断言和执行时机。能发现同一个错误的检查，只有在需要它的环境中确实执行，才可以替代原用例。

| 处理 | 判断依据 | 操作 |
| --- | --- | --- |
| 保留 | 仍能独立发现真实回归、边界错误、遗漏的副作用或兼容性问题 | 保留能区分正确与错误行为的输入和断言 |
| 合并 | 多条用例重复准备数据，或同样条件下的断言完全重复 | 共用准备步骤或参数化。保留能发现不同错误的样例 |
| 重写 | 行为仍重要，但断言依赖私有调用、测试只检查模拟对象、结果依赖顺序或时钟 | 改从公开入口核对结果。能复现原缺陷时，用它确认新用例有效 |
| 删除 | 功能与兼容承诺均已撤销，或已有检查在相同条件下覆盖全部有效断言 | 确认替代检查会运行，或指出已移除的约定。删除后运行相关检查 |

覆盖相同代码、长期未失败、执行慢、暂时跳过或由 AI 编写，都不能单独作为删除依据。跳过的用例先查原因和恢复条件。无法确认替代关系时，保留原用例并说明疑点。

### 清理过期草稿的例子

约定只删除更新时间早于截止时间的草稿。

| 输入 | 应观察的结果 | 能发现的错误 |
| --- | --- | --- |
| 早于截止时间的草稿 | 删除 | 清理逻辑没有生效 |
| 恰好等于截止时间的草稿 | 保留 | 把 `<` 写成 `<=` |
| 早于截止时间的已发布文章 | 保留 | 遗漏草稿状态条件 |

三条记录可以共用一次清理操作，按记录标识核对结果。只核对数量会漏掉删错对象。另一篇更早的草稿若能触发批量处理或分页边界，就有独立价值。

## 缩短测试耗时

- **先定位。** 优先看已有报告，区分构建、启动、数据准备、执行、重试和清理。没有记录且需要判断瓶颈时，再计时常用入口。并行执行看实际等待时间。
- **减少重复工作。** 若多组用例反复启动相同服务，可共享进程，用独立数据、事务回滚或临时目录隔离状态。改变服务配置或验证启动过程的用例仍需独立启动。
- **选择验证层级。** 纯计算的输入组合放在单元测试。依赖数据库约束、文件读写或模块协作的行为保留集成测试。端到端用例覆盖只有经过真实入口才能发现的错误。参数化能减少重复代码，未必缩短运行时间。
- **按项目安排频率。** 依据失败后果、改动范围、实测耗时和项目现有流程选择运行时机。需要外部服务或特定硬件的检查，应说明触发条件。不得擅自移出必跑项或放宽断言。
- **复测。** 用相同环境和入口比较调整前后的实际耗时，并核对关键样例、跳过项和检查范围。单独说明移出的检查。只有估算时标明估算。

## 排查偶发失败

先保留首个失败的输入、错误、顺序和运行条件。用最小范围复现。若单跑通过，检查相邻用例、执行顺序和并发条件。单跑通过不能排除原故障。

| 现象 | 优先排查 |
| --- | --- |
| 跨日期、时区或随机输入时失败 | 固定可复现的时间和随机种子，保留触发问题的边界输入 |
| 只在整套或并行运行时失败 | 检查共享状态、端口、临时路径、进程和清理顺序 |
| 等待异步操作时失败 | 等待可观察事件或状态变化，按项目约定设置超时。并发缺陷用同步机制重现关键顺序 |
| 依赖外部服务时失败 | 区分服务不可用、数据变化和代码回归。只在受控边界模拟依赖，保留真实集成风险的说明 |

修复后在原触发条件下复测。不要靠延长固定等待、忽略异常或不断重跑取得通过结果。暂时无法复现时，说明原始失败和仍未知的条件。

## 参考来源

- DeepSeek Harness 的[提交前检查选择](https://github.com/deepseek-ai/deepseek-harness/blob/master/.agents/skills/dsh-pre-push-checks/SKILL.md)和[CI 测试可靠性](https://github.com/deepseek-ai/deepseek-harness/blob/master/.agents/skills/dsh-ci-test-reliability/SKILL.md)。
- SGLang 的[单元测试准入规则](https://github.com/sgl-project/sglang/blob/main/.claude/rules/unit-test-admission.md)、[测试编写与执行频率](https://github.com/sgl-project/sglang/blob/main/.agents/skills/write-sglang-test/SKILL.md)、[测试审查](https://github.com/sgl-project/sglang/blob/main/.agents/skills/ci-test-audit/SKILL.md)和[具体审查案例](https://github.com/sgl-project/sglang/blob/main/.agents/skills/ci-test-audit/action-items.md)。另见 [SGLang Omni 编码规范的测试章节](https://github.com/sgl-project/sglang-omni/blob/main/.claude/skills/code-review/coding-style.md#tests)。
- Lauren Tan 的 [pstack](https://github.com/cursor/plugins/blob/main/pstack/README.md) 中的[行为测试原则](https://github.com/cursor/plugins/blob/main/pstack/skills/principle-test-behavior-not-implementation/SKILL.md)和[缺陷修复中的 TDD](https://github.com/cursor/plugins/blob/main/pstack/skills/tdd/SKILL.md)。
