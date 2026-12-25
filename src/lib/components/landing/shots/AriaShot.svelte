<!--
  Aria, the app's help assistant, as the chat panel draws it (ui/AIChatbot.svelte):
  the pink header, the student's and Aria's bubbles and the message box.
  The panel's own styles (copied, since they are scoped there), not fixed to
  the corner. The answers follow the app's rules (booking window, one request).
-->
<script lang="ts">
	import { Bot, Send } from 'lucide-svelte';

	const time = '9:25 AM';
</script>

<div class="panel">
	<div class="chat-header">
		<div class="flex items-center gap-3">
			<div class="ai-avatar"><Bot size={22} class="text-white" /></div>
			<div>
				<p class="text-lg leading-tight font-bold text-white">Aria</p>
				<p class="text-xs font-medium text-white/80">AI Requisition &amp; Inventory Assistant</p>
			</div>
		</div>
	</div>
	<div class="messages-area">
		<div class="flex flex-col gap-4">
			<div class="flex justify-end">
				<div class="user-bubble">
					<p class="text-sm leading-relaxed text-white">How far ahead can I book equipment?</p>
					<p class="mt-1.5 text-right text-[10px] text-white/50">{time}</p>
				</div>
			</div>
			<div class="flex items-start gap-2.5">
				<div class="bot-avatar"><Bot size={16} class="text-white" /></div>
				<div class="max-w-[84%]">
					<div class="assistant-bubble">
						<div class="prose">
							<p>From the <strong>day after tomorrow</strong> up to <strong>7 days</strong> ahead. You can have one open request at a time.</p>
						</div>
					</div>
					<p class="mt-1 pl-1 text-[10px] text-gray-400">{time}</p>
				</div>
			</div>
		</div>
	</div>
	<div class="input-area">
		<div class="input-wrapper">
			<span class="input-field">Message Aria…</span>
			<span class="send-btn"><Send size={16} /></span>
		</div>
	</div>
</div>

<style>
	/* From ui/AIChatbot.svelte, without the fixed position. */
	.panel { width: 100%; max-width: 420px; display: flex; flex-direction: column; border-radius: 24px; background: #fff; box-shadow: 0 32px 80px rgba(0, 0, 0, 0.18), 0 0 0 1px rgba(0, 0, 0, 0.06); overflow: hidden; text-align: left; }
	.chat-header { padding: 16px 20px; background: linear-gradient(135deg, #db2777 0%, #be185d 100%); }
	.ai-avatar { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 50%; background: rgba(255, 255, 255, 0.2); flex-shrink: 0; }
	.messages-area { padding: 20px 18px; background: #fff; }
	.user-bubble { max-width: 78%; background: linear-gradient(135deg, #db2777, #be185d); border-radius: 18px 18px 4px 18px; padding: 10px 14px; box-shadow: 0 4px 12px rgba(219, 39, 119, 0.25); }
	.bot-avatar { display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; margin-top: 2px; border-radius: 50%; background: linear-gradient(135deg, #db2777, #be185d); flex-shrink: 0; }
	.assistant-bubble { background: #f3f4f6; border-radius: 20px; padding: 12px 15px; }
	.prose { font-size: 14px; line-height: 1.5; color: #374151; }
	.prose p { margin: 0; }
	.prose strong { color: #111827; }
	.input-area { padding: 12px 18px 16px; background: #fff; border-top: 1px solid #e5e7eb; }
	.input-wrapper { position: relative; display: flex; align-items: center; border: 2px solid #db2777; border-radius: 28px; background: #fff; }
	.input-field { flex: 1; padding: 11px 54px 11px 18px; font-size: 14px; line-height: 1.5; color: #9ca3af; }
	.send-btn { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 50%; background: #d1d5db; color: #fff; }
</style>
