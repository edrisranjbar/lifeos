<?php

declare(strict_types=1);

namespace LifeOS\Infrastructure;

use PDO;

class Database
{
    public function config(): array
    {
        require_once dirname(__DIR__, 3).'/db.php';

        return life_os_config();
    }

    public function connection(): PDO
    {
        $this->config();

        return life_os_db();
    }
}
