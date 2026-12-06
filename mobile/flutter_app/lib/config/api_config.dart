class ApiConfig {
  static const String serverDomain = String.fromEnvironment(
    'SERVER_DOMAIN',
    defaultValue: 'amrani09.ddns.net',
  );

  static const String httpsPort = String.fromEnvironment(
    'HTTPS_PORT',
    defaultValue: '5687',
  );

  static const String baseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://amrani09.ddns.net:5687/api/v1',
  );
}
