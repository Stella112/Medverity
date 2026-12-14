-- Reasoning models spend output tokens on thinking, so 2000 is too tight.
update settings set value = '8000' where key = 'ai_max_tokens';
