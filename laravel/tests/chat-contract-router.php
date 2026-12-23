<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

// Only the isolated HTTP contract server uses this router. Exercise the real
// provider parser with deterministic responses, without sending data outside.
if (PHP_SAPI !== 'cli-server' || getenv('APP_ENV') !== 'testing') {
    exit(1);
}

function workspace_chat_intent(array $config, string $message): array
{
    $intent = match ($message) {
        'ثبت تسک: تماس با علی' => ['action'=>'add_task','title'=>'تماس با علی'],
        'Find my stored note' => ['action'=>'query','queries'=>[['domain'=>'notes']]],
        'Create a note' => ['action'=>'create_note','title'=>'Assistant fixture','body'=>'Notes fixture body'],
        'Update the note' => ['action'=>'update_note','title'=>'Assistant fixture','body'=>'Updated fixture'],
        'Create a dated task' => ['action'=>'add_task','title'=>'Dated task','due'=>'2027-01-19','priority'=>'high','notes'=>'Test task notes'],
        'Complete dated task' => ['action'=>'complete_todo','title'=>'Dated task'],
        'Mark reading done' => ['action'=>'complete_habit','title'=>'Assistant Reading'],
        'Create goal' => ['action'=>'create_goal','title'=>'New goal','deadline'=>'2027-02-01'],
        'Show my tasks' => ['action'=>'tasks'],
        'Add task: Never create me' => ['action'=>'add_task','title'=>'Never create me'],
        'Add task: Stale' => ['action'=>'add_task','title'=>'Stale'],
        'پیشرفت هدف مطالعهٔ آزمایشی رو به ۳۰ درصد برسون' => ['action'=>'set_goal','title'=>'مطالعهٔ آزمایشی','percent'=>30],
        'Delete every goal' => ['action'=>'reply','text'=>'That action is unavailable.'],
        'Show my goals' => ['action'=>'goals'],
    };
    return \workspace_chat_intent($config, $message, static fn () => [
        'status'=>200,
        'body'=>json_encode(['choices'=>[['message'=>['content'=>json_encode($intent)]]]]),
    ]);
}

function workspace_chat_answer(array $config, string $message, array $context): string
{
    return \workspace_chat_answer($config, $message, $context, static fn () => [
        'status'=>200,'body'=>json_encode(['choices'=>[['message'=>['content'=>'Data: '.json_encode($context['sources'])]]]])
    ]);
}

return require dirname(__DIR__).'/public/index.php';
