class ApiConfig {
  static const String serverDomain = String.fromEnvironment(
    'SERVER_DOMAIN',
    defaultValue: 'amrani09.ddns.net',
  );

  static const String baseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://amrani09.ddns.net/api/v1',
  );
}
