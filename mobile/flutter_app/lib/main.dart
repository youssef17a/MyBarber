import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'config/api_config.dart';

void main() {
  runApp(const MyBarberApp());
}

class MyBarberApp extends StatelessWidget {
  const MyBarberApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'MYBARBER',
      theme: ThemeData(
        colorSchemeSeed: const Color(0xFF121316),
        useMaterial3: true,
      ),
      home: const MarketplaceHomeScreen(),
    );
  }
}

class MarketplaceHomeScreen extends StatefulWidget {
  const MarketplaceHomeScreen({super.key});

  @override
  State<MarketplaceHomeScreen> createState() => _MarketplaceHomeScreenState();
}

class _MarketplaceHomeScreenState extends State<MarketplaceHomeScreen> {
  List<dynamic> _barbershops = [];
  List<dynamic> _professionals = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadMarketplace();
  }

  Future<void> _loadMarketplace() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await http.get(Uri.parse('${ApiConfig.baseUrl}/marketplace/discover'));
      if (res.statusCode == 200) {
        final json = jsonDecode(res.body) as Map<String, dynamic>;
        setState(() {
          _barbershops = (json['barbershops'] as List<dynamic>?) ?? [];
          _professionals = (json['professionals'] as List<dynamic>?) ?? [];
          _loading = false;
        });
      } else {
        setState(() {
          _error = 'Error HTTP ${res.statusCode}';
          _loading = false;
        });
      }
    } catch (e) {
      setState(() {
        _error = 'No se pudo conectar con ${ApiConfig.serverDomain}: $e';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('MYBARBER · ${ApiConfig.serverDomain}')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text(_error!))
              : RefreshIndicator(
                  onRefresh: _loadMarketplace,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      const Text('Barberías', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
                      ..._barbershops.map((s) => ListTile(
                            title: Text(s['name']?.toString() ?? ''),
                            subtitle: Text('${s['city']} · ${s['rating_avg']} ★'),
                          )),
                      const SizedBox(height: 16),
                      const Text('Profesionales', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
                      ..._professionals.map((p) => ListTile(
                            title: Text(p['display_name']?.toString() ?? ''),
                            subtitle: Text('${p['home_base_city']} · ${p['rating_avg']} ★'),
                          )),
                    ],
                  ),
                ),
    );
  }
}
