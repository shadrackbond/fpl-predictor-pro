import { useState, useRef, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { 
  Send, 
  Loader2, 
  Bot, 
  User,
  Sparkles,
  Plus,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';
import ReactMarkdown from 'react-markdown';
import { resolveAssistantReply, type AssistantReply } from '@/lib/assistant-response';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  mode?: AssistantReply['mode'];
  notice?: string;
}

interface AssistantTeamData {
  team_name?: string | null;
  overall_rank?: number | null;
  overall_points?: number | null;
  free_transfers?: number | null;
  bank?: number | null;
  chips_available?: unknown;
}

interface AIAssistantProps {
  teamData?: AssistantTeamData | null;
  gameweekId: number | null;
  predictions?: Map<number, number>;
  isActive?: boolean;
  className?: string;
}

const suggestedQuestions = [
  "Should I wildcard this week?",
  "Who should I captain?",
  "Bench Saka or Palmer?",
  "Is this a good differential for top 100k?",
  "Which transfers should I prioritize?",
  "Should I take a hit this week?",
];

export function AIAssistant({ 
  teamData, 
  gameweekId,
  predictions,
  isActive = true,
  className 
}: AIAssistantProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isActive && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isLoading, isActive]);

  useEffect(() => {
    if (isActive && inputRef.current) {
      inputRef.current.focus({ preventScroll: true });
    }
  }, [isActive]);

  const handleSend = async () => {
    if (!input.trim() || isLoading) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: input.trim(),
      timestamp: new Date(),
    };

    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    try {
      const result = await supabase.functions.invoke('ai-fpl-assistant', {
        timeout: 45_000,
        body: {
          question: userMessage.content,
          team_data: teamData,
          gameweek_id: gameweekId,
          predictions: predictions ? Object.fromEntries(predictions) : {},
          conversation_history: messages.filter(m => !m.mode || m.mode === 'ai').slice(-6).map(m => ({
            role: m.role,
            content: m.content,
          })),
        },
      });

      const reply = await resolveAssistantReply(result, {
        question: userMessage.content,
        teamData,
        predictions: predictions ? Object.fromEntries(predictions) : {},
      });

      const assistantMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: reply.content,
        mode: reply.mode,
        notice: reply.notice,
        timestamp: new Date(),
      };

      setMessages(prev => [...prev, assistantMessage]);
    } catch (error) {
      console.error('AI Assistant error:', error);
      const errorMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: "The assistant request could not be completed. Please check your connection and try again.",
        mode: 'error',
        timestamp: new Date(),
      };
      setMessages(prev => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuickQuestion = (question: string) => {
    setInput(question);
    inputRef.current?.focus();
  };

  return (
    <Card className={cn(
      "flex h-[calc(100dvh-20rem)] min-h-[560px] flex-col overflow-hidden border-border shadow-sm sm:min-h-[620px]",
      className
    )}>
      <CardHeader className="shrink-0 border-b border-border/50 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex flex-wrap items-center gap-2 text-base sm:text-lg">
            <div className="p-1.5 rounded-lg gradient-primary">
              <Bot className="w-4 h-4 text-primary-foreground" />
            </div>
            FPL AI Assistant
            <Badge variant="secondary" className="text-xs">Beta</Badge>
          </CardTitle>
          <Button
            variant="ghost"
            size="sm"
            disabled={isLoading || messages.length === 0}
            onClick={() => {
              setMessages([]);
              setInput('');
              inputRef.current?.focus();
            }}
            className="gap-2"
          >
            <Plus className="h-4 w-4" />
            New chat
          </Button>
        </div>
        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          <Badge variant="outline">{gameweekId ? `Gameweek ${gameweekId}` : 'No gameweek selected'}</Badge>
          <Badge variant="outline">{teamData?.team_name || 'No team imported'}</Badge>
        </div>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col p-0">
        {/* Messages */}
        <div
          ref={scrollRef}
          role="log"
          aria-label="FPL assistant conversation"
          aria-live="polite"
          aria-relevant="additions text"
          tabIndex={0}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6"
        >
          {messages.length === 0 ? (
            <div className="mx-auto max-w-2xl space-y-6">
              <div className="text-center py-6">
                <Sparkles className="w-12 h-12 mx-auto text-primary mb-3" />
                <h3 className="text-xl font-semibold">Let’s talk about your gameweek.</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  I can help with captain picks, transfers, chip strategy, and more.
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium text-muted-foreground">Start with a question:</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {suggestedQuestions.map((q, i) => (
                    <Button
                      key={i}
                      variant="outline"
                      size="sm"
                      className="h-auto justify-start whitespace-normal px-3 py-3 text-left text-sm"
                      onClick={() => handleQuickQuestion(q)}
                    >
                      {q}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-5">
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={cn(
                    "flex gap-3",
                    message.role === 'user' ? "flex-row-reverse" : ""
                  )}
                >
                  <Avatar className="h-8 w-8 shrink-0">
                    <AvatarFallback className={cn(
                      message.role === 'user' 
                        ? "bg-primary text-primary-foreground" 
                        : "bg-accent text-accent-foreground"
                    )}>
                      {message.role === 'user' ? (
                        <User className="w-4 h-4" />
                      ) : (
                        <Bot className="w-4 h-4" />
                      )}
                    </AvatarFallback>
                  </Avatar>
                  <div className={cn(
                    "min-w-0 flex-1 break-words rounded-lg p-3 text-sm sm:p-4",
                    message.role === 'user'
                      ? "bg-primary text-primary-foreground sm:ml-8"
                      : "bg-muted sm:mr-8"
                  )}>
                    {message.role === 'assistant' ? (
                      <div className="prose prose-sm dark:prose-invert max-w-none [&>p]:mb-2 [&>ul]:mb-2 [&>ol]:mb-2 [&_pre]:overflow-x-auto [&_strong]:text-primary">
                        {message.mode === 'basic' && (
                          <div className="not-prose mb-3 space-y-2 border-b border-border pb-3">
                            <Badge variant="outline">Basic advice · AI unavailable</Badge>
                            <p className="text-sm text-muted-foreground">{message.notice}</p>
                          </div>
                        )}
                        {message.mode === 'error' && <Badge variant="outline" className="not-prose mb-2">Request failed</Badge>}
                        <ReactMarkdown>{message.content}</ReactMarkdown>
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap">{message.content}</p>
                    )}
                    <p className={cn(
                      "text-xs mt-2",
                      message.role === 'user' ? "opacity-70" : "text-muted-foreground"
                    )}>
                      {message.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                </div>
              ))}
              {isLoading && (
                <div role="status" className="flex gap-3">
                  <Avatar className="w-8 h-8">
                    <AvatarFallback className="bg-accent text-accent-foreground">
                      <Bot className="w-4 h-4" />
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex items-center gap-2 rounded-lg bg-muted p-3 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Thinking about your question…
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Input */}
        <div className="shrink-0 border-t border-border/50 p-4 sm:px-6">
          <form 
            onSubmit={(e) => { e.preventDefault(); handleSend(); }}
            className="mx-auto flex max-w-3xl gap-2"
          >
            <Input
              ref={inputRef}
              aria-label="Your FPL question"
              value={input}
              maxLength={4000}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about your team..."
              disabled={isLoading}
              className="min-w-0 flex-1"
            />
            <Button 
              type="submit"
              disabled={isLoading || !input.trim()}
              size="icon"
              aria-label="Send message"
              className="shrink-0"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </Button>
          </form>
          <p className="mx-auto mt-3 max-w-3xl text-xs text-muted-foreground">
            AI advice can be wrong. Check team news and availability before the deadline.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
