<?php

declare(strict_types=1);

namespace LifeOS\Infrastructure;

use Illuminate\Http\Client\Pool;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

final class WeatherForecast
{
    public function __construct(private Database $database) {}

    public function fetch(): array
    {
        $this->database->config();
        require_once dirname(__DIR__, 3).'/lib/runtime_config.php';
        $timezone = life_os_timezone();
        $location = (string) life_os_setting('weather_location', 'LIFEOS_WEATHER_LOCATION', 'Qeshm');
        $common = life_os_weather_coordinates() + ['timezone' => $timezone];
        $endpoints = [
            'weather' => ['https://api.open-meteo.com/v1/forecast', $common + [
                'current' => 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,is_day',
                'daily' => 'weather_code,temperature_2m_max,temperature_2m_min', 'forecast_days' => 8,
            ]],
            'marine' => ['https://marine-api.open-meteo.com/v1/marine', $common + [
                'hourly' => 'sea_level_height_msl', 'current' => 'sea_level_height_msl', 'forecast_days' => 2, 'cell_selection' => 'sea',
            ]],
        ];

        $responses = Http::pool(function (Pool $pool) use ($endpoints): array {
            $requests = [];
            foreach ($endpoints as $key => [$url, $params]) {
                $requests[] = $pool->as($key)->acceptJson()->connectTimeout(5)->timeout(12)
                    ->withoutRedirecting()->get($url, $params);
            }

            return $requests;
        });

        $result = ['weather' => null, 'marine' => null, 'location' => $location, 'timezone' => $timezone];
        foreach (array_keys($endpoints) as $key) {
            $response = $responses[$key] ?? null;
            if ($response instanceof Response && $response->status() === 200) {
                $data = $response->json();
                if (is_array($data) && empty($data['error'])) {
                    $result[$key] = $data;
                }
            }
        }

        return $result;
    }
}
